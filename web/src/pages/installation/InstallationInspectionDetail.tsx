import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import clsx from 'clsx';
import { ArrowLeft, Ban, Camera, CheckCircle2, Circle, Images, MessageSquareWarning, RotateCcw, Save, XCircle } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useProject } from '../../lib/project';
import { useToast } from '../../components/Toast';
import { AttachmentsPanel } from '../../components/Attachments';
import { Badge, Button, Card, ConfirmDialog, ErrorBox, Field, MissingList, Modal, PageHeader, Spinner, StatusBadge } from '../../components/ui';
import {
  APPROVAL_GROUP,
  DOC_STATUS,
  MINUTES_SIGN_STATUS,
  QUALITY_STATUS,
  ROLE_LABELS,
  ROUND_RESULT,
  SIGN_METHOD,
  SIGN_ROLE_LABELS,
  SIGN_STATUS,
  STAGE,
  fmtDate,
  fmtDateTime,
} from '../../lib/labels';
import type { ChecklistItemTemplate, InspectionRound, InstallationInspection, Signature, SourceVersion } from '../../lib/types';
import { toleranceText } from './ChecklistTemplates';
import { DefectFormModal, type DefectDefaults } from '../../components/DefectForm';
import { DEFECT_STATUS, SEVERITY_TONE } from '../../lib/labels';

interface Detail {
  inspection: InstallationInspection;
  drawing: SourceVersion | null;
  method: SourceVersion | null;
  signatures: Signature[];
  requiredRoles: string[];
  missingRoles: string[];
  fieldTestWorkItems: string[];
  fieldTests: Record<string, number>;
  history: { id: string; entityType: string; field: string; fromStatus?: string | null; toStatus: string; userName?: string | null; role?: string | null; note?: string | null; createdAt: string }[];
}
const today = () => new Date().toISOString().slice(0, 10);

export function InstallationInspectionDetailPage() {
  const { id } = useParams();
  const { projectId, can } = useProject();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [blockedErr, setBlockedErr] = useState<ApiError | null>(null);
  const [selectedPos, setSelectedPos] = useState<string | null>(null);
  const [signing, setSigning] = useState(false);
  const [voiding, setVoiding] = useState(false);
  const [voidReason, setVoidReason] = useState('');

  const q = useQuery({ queryKey: ['installation-inspection', projectId, id], queryFn: () => api.get<Detail>(`/projects/${projectId}/installation-inspections/${id}`) });
  const refresh = () => ['installation-inspection', 'installation-inspections', 'stats', 'positions', 'position', 'attachments'].forEach((k) => qc.invalidateQueries({ queryKey: [k, projectId] }));
  const onError = (e: unknown) => (e instanceof ApiError && e.missing?.length ? setBlockedErr(e) : toast.error(e));
  const action = useMutation({
    mutationFn: ({ url, body }: { url: string; body?: unknown; ok: string }) => api.post(`/projects/${projectId}${url}`, body),
    onSuccess: (_r, v) => {
      toast.success(v.ok);
      refresh();
    },
    onError,
  });
  const run = (url: string, ok: string, body?: unknown) => action.mutate({ url, body, ok });
  const del = useMutation({
    mutationFn: () => api.del(`/projects/${projectId}/installation-inspections/${id}`),
    onSuccess: () => {
      toast.success('Đã xoá phiếu');
      refresh();
      navigate('/inspections/installation');
    },
    onError,
  });

  const d = q.data;
  const byPosition = useMemo(() => {
    const m = new Map<string, InspectionRound[]>();
    for (const r of d?.inspection.rounds ?? []) m.set(r.positionId, [...(m.get(r.positionId) ?? []), r]);
    return m;
  }, [d]);
  useEffect(() => {
    if (!selectedPos && byPosition.size) setSelectedPos([...byPosition.keys()][0]);
  }, [byPosition, selectedPos]);

  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBox error={q.error} />;
  const m = d!.inspection;
  const voided = !!m.voidedAt;
  const isSup = m.stage === 'SUPERVISOR';
  const latestOf = (rs: InspectionRound[]) => rs[rs.length - 1];
  const allPassed = [...byPosition.values()].every((rs) => latestOf(rs).result === 'PASS');
  const steps = isSup
    ? [
        { label: 'Trình tư vấn', done: !!m.submittedAt },
        { label: 'Ghi nhận kết quả tư vấn', done: [...byPosition.values()].every((rs) => latestOf(rs).kind === 'SUPERVISOR' && latestOf(rs).result !== 'PENDING') },
        { label: 'Lập biên bản', done: m.signStatus !== 'NOT_CREATED' },
        { label: 'Ký đủ các bên', done: m.signStatus === 'SIGNED_ALL' },
      ]
    : [
        { label: 'Điền checklist, ảnh', done: [...byPosition.values()].every((rs) => latestOf(rs).items.every((i) => i.passed !== null)) },
        { label: 'Kết luận từng vị trí', done: [...byPosition.values()].every((rs) => latestOf(rs).result !== 'PENDING') },
        { label: 'Khắc phục & kiểm tra lại (nếu không đạt)', done: allPassed },
        { label: 'Lập biên bản', done: m.signStatus !== 'NOT_CREATED' },
        { label: 'Ký đủ', done: m.signStatus === 'SIGNED_ALL' },
      ];
  const rounds = selectedPos ? byPosition.get(selectedPos) ?? [] : [];

  return (
    <div>
      <Link to="/inspections/installation" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
        <ArrowLeft className="h-4 w-4" /> Danh sách phiếu
      </Link>
      <PageHeader
        title={`Phiếu ${m.code} · ${STAGE[m.stage].label}`}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            {m.workItem.name} · Biên bản {m.minutesNo} <StatusBadge map={MINUTES_SIGN_STATUS} value={m.signStatus} />
            {isSup && (m.submittedAt ? <Badge tone="blue">Đã trình TVGS {fmtDate(m.submittedAt)}</Badge> : <Badge tone="gray">Chưa trình TVGS</Badge>)}
          </span>
        }
        actions={
          <>
            {!voided && can('VOID_SIGNED') && <Button variant="ghost" size="sm" onClick={() => setVoiding(true)}>Huỷ phiếu</Button>}
            {!voided && m.signStatus === 'NOT_CREATED' && !m.submittedAt && can('DELETE_UNSIGNED', m.createdById) && <Button variant="ghost" size="sm" onClick={() => window.confirm(`Xoá phiếu ${m.code}?`) && del.mutate()}>Xoá</Button>}
          </>
        }
      />
      {voided && <div className="mb-4 flex items-center gap-2 rounded-md bg-slate-700 px-4 py-2 text-sm font-medium text-white"><Ban className="h-4 w-4" /> Phiếu đã huỷ: {m.voidReason}</div>}

      {!voided && (
        <div className="card mb-4 p-3">
          <ol className="grid gap-2 sm:grid-cols-3 xl:grid-cols-5">
            {steps.map((s, i) => (
              <li key={s.label} className={clsx('flex items-center gap-2 rounded-md border p-2 text-sm', s.done ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-slate-200 text-slate-700')}>
                {s.done ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> : <Circle className="h-4 w-4 shrink-0 text-slate-300" />}
                {i + 1}. {s.label}
              </li>
            ))}
          </ol>
        </div>
      )}

      <div className="mb-4 grid gap-3 md:grid-cols-2">
        <RefCard label="Bản vẽ tham chiếu" v={d!.drawing} />
        <RefCard label="Biện pháp thi công" v={d!.method} />
      </div>

      {isSup && !m.submittedAt && !voided && can('INSPECTION_CREATE') && (
        <SubmitBar onSubmit={(date) => run(`/installation-inspections/${m.id}/submit`, 'Đã trình tư vấn', { submittedAt: date })} loading={action.isPending} />
      )}

      <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
        <Card title={`Vị trí (${byPosition.size})`} bodyClassName="p-0">
          <ul className="max-h-[70vh] divide-y divide-slate-100 overflow-y-auto">
            {[...byPosition.entries()].map(([pid, rs]) => {
              const last = latestOf(rs);
              const p = last.position;
              return (
                <li key={pid}>
                  <button className={clsx('block w-full px-3 py-2 text-left text-sm hover:bg-slate-50', selectedPos === pid && 'bg-brand-50')} onClick={() => setSelectedPos(pid)}>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold">{p.code}</span>
                      <span className="ml-auto"><StatusBadge map={ROUND_RESULT} value={last.result} /></span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-slate-500">
                      <StatusBadge map={QUALITY_STATUS} value={p.qualityStatus} /> · lần {last.roundNo}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>

        <div className="space-y-4">
          {rounds.length > 0 && (
            <PositionRounds
              key={selectedPos}
              inspection={m}
              rounds={rounds}
              voided={voided}
              fieldTestRequired={d!.fieldTestWorkItems.includes(rounds[0].position.productType.workItem.code)}
              fieldTests={d!.fieldTests[rounds[0].positionId] ?? 0}
              onChanged={refresh}
              onBlocked={setBlockedErr}
            />
          )}

          <Card
            title="Biên bản và chữ ký"
            actions={
              !voided &&
              can('INSPECTION_CREATE') && (
                <>
                  {m.signStatus === 'NOT_CREATED' && <Button size="sm" loading={action.isPending} onClick={() => run(`/installation-inspections/${m.id}/minutes`, 'Đã lập biên bản')}>Lập biên bản</Button>}
                  {m.signStatus !== 'NOT_CREATED' && <Button size="sm" onClick={() => setSigning(true)}>Ghi nhận chữ ký</Button>}
                </>
              )
            }
          >
            <div className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <div className="mb-1 text-xs font-medium text-slate-500">Vai trò ký bắt buộc ({isSup ? 'biên bản tư vấn' : 'biên bản nội bộ'})</div>
                <ul className="space-y-1">
                  {d!.requiredRoles.map((r) => (
                    <li key={r} className="flex items-center gap-2">
                      {d!.missingRoles.includes(r) ? <Circle className="h-4 w-4 text-slate-300" /> : <CheckCircle2 className="h-4 w-4 text-emerald-600" />}
                      {SIGN_ROLE_LABELS[r] ?? r}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-slate-500">
                  {isSup ? 'Ký đủ → vị trí Đạt TVGS chuyển "Đã ký đủ các bên" (Hoàn thành).' : 'Ký đủ → vị trí chuyển "Đã ký nội bộ".'} Lập biên bản khi mọi vị trí có lần kiểm tra mới nhất Đạt.
                </p>
              </div>
              <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
                {d!.signatures.length === 0 && <li className="px-3 py-2 text-slate-500">Chưa có chữ ký</li>}
                {d!.signatures.map((s) => (
                  <li key={s.id} className={clsx('px-3 py-1.5', s.voidedAt && 'text-slate-400 line-through')}>
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{s.signerName}</span>
                      <span className="text-xs text-slate-500">{SIGN_ROLE_LABELS[s.signRole] ?? s.signRole}</span>
                      {!s.voidedAt && !voided && can('VOID_SIGNED') && (
                        <button className="ml-auto text-xs text-slate-400 hover:text-red-600" onClick={() => { const reason = window.prompt('Lý do huỷ chữ ký?'); if (reason) run(`/installation-inspections/${m.id}/signatures/${s.id}/void`, 'Đã huỷ chữ ký', { reason }); }}>Huỷ</button>
                      )}
                    </div>
                    <div className="text-xs text-slate-500">{s.organization} · {fmtDate(s.signedAt)} · {SIGN_METHOD[s.method]}</div>
                  </li>
                ))}
              </ul>
            </div>
          </Card>

          <Card title="Ảnh, biên bản và file của phiếu">
            <AttachmentsPanel entityType="installation_inspection" entityId={m.id} kinds={['PHOTO', 'MINUTES', 'OTHER']} canUpload={!voided} />
          </Card>

          <Card title="Lịch sử">
            <ol className="relative max-h-96 space-y-3 overflow-y-auto border-l border-slate-200 pl-4">
              {d!.history.map((h) => (
                <li key={h.id} className="text-sm">
                  <span className="absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full border-2 border-white bg-brand-500" />
                  <div className="font-medium text-slate-800">{historyText(h)}</div>
                  <div className="text-xs text-slate-500">{h.userName} ({ROLE_LABELS[h.role ?? ''] ?? h.role}) · {fmtDateTime(h.createdAt)}</div>
                  {h.note && <div className="text-xs text-slate-600">{h.note}</div>}
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      {signing && <SignModal id={m.id} roles={d!.requiredRoles} onClose={() => setSigning(false)} onDone={refresh} />}
      <Modal open={!!blockedErr} onClose={() => setBlockedErr(null)} title="Chưa thực hiện được" size="sm" footer={<Button onClick={() => setBlockedErr(null)}>Đã hiểu</Button>}>
        <p className="text-sm text-slate-700">{blockedErr?.message}</p>
        <MissingList missing={blockedErr?.missing} />
      </Modal>
      <ConfirmDialog
        open={voiding}
        title="Huỷ phiếu"
        message="Phiếu được giữ lại để truy xuất. Trạng thái của vị trí không tự lùi — Admin dùng sửa nhầm nếu cần."
        danger
        confirmLabel="Huỷ phiếu"
        onConfirm={() => { run(`/installation-inspections/${m.id}/void`, 'Đã huỷ phiếu', { reason: voidReason }); setVoiding(false); }}
        onClose={() => setVoiding(false)}
      >
        <Field label="Lý do huỷ" required className="mt-3"><input className="input" value={voidReason} onChange={(e) => setVoidReason(e.target.value)} /></Field>
      </ConfirmDialog>
    </div>
  );
}

function historyText(h: Detail['history'][number]) {
  if (h.field === 'qualityStatus') return `Chất lượng: ${QUALITY_STATUS[h.fromStatus ?? '']?.label ?? h.fromStatus ?? '—'} → ${QUALITY_STATUS[h.toStatus]?.label ?? h.toStatus}`;
  if (h.field === 'signStatus' && h.entityType === 'position') return `Biên bản vị trí: ${SIGN_STATUS[h.fromStatus ?? '']?.label ?? '—'} → ${SIGN_STATUS[h.toStatus]?.label ?? h.toStatus}`;
  if (h.field === 'signStatus') return `Biên bản phiếu: ${MINUTES_SIGN_STATUS[h.fromStatus ?? '']?.label ?? '—'} → ${MINUTES_SIGN_STATUS[h.toStatus]?.label ?? h.toStatus}`;
  if (h.field.startsWith('round:')) return `Kết luận ${h.field.slice(6)}: ${ROUND_RESULT[h.toStatus]?.label ?? h.toStatus}`;
  if (h.field.startsWith('supervisor:')) return `Kết quả tư vấn ${h.field.slice(11)}: ${h.toStatus === 'PASS' ? 'Đạt' : 'Yêu cầu khắc phục'}`;
  if (h.field === 'created') return `Tạo phiếu (${STAGE[h.toStatus]?.label ?? h.toStatus})`;
  if (h.field === 'submitted') return 'Trình tư vấn';
  if (h.field === 'voided') return 'Huỷ phiếu';
  return `${h.field}: ${h.fromStatus ?? '—'} → ${h.toStatus}`;
}

function RefCard({ label, v }: { label: string; v: SourceVersion | null }) {
  return (
    <div className={clsx('card p-3 text-sm', v && v.status !== 'APPROVED' && 'border-red-300 bg-red-50')}>
      <div className="text-xs font-medium text-slate-500">{label}</div>
      {v ? (
        <>
          <div className="mt-0.5 flex flex-wrap items-center gap-2">
            <Link to={`/documents/${v.document.id}`} className="font-semibold text-brand-700 hover:underline">{v.document.code}</Link>
            <span className="font-mono text-xs">Rev.{v.revision}</span>
            {v.status === 'APPROVED' ? <StatusBadge map={APPROVAL_GROUP} value={v.approvalGroup} /> : <StatusBadge map={DOC_STATUS} value={v.status} />}
          </div>
          <div className="text-slate-600">{v.document.name}</div>
          {v.status === 'SUPERSEDED' && <div className="mt-1 text-xs font-semibold text-red-700">ĐÃ THAY THẾ — KHÔNG DÙNG CHO THI CÔNG</div>}
          {v.approvalGroup === 'APPROVED_WITH_COMMENTS' && v.approvalComments && (
            <div className="mt-1 flex gap-1 text-xs text-amber-800"><MessageSquareWarning className="h-3.5 w-3.5 shrink-0" /> {v.approvalComments}</div>
          )}
        </>
      ) : (
        <div className="mt-0.5 text-slate-400">Không có</div>
      )}
    </div>
  );
}

function SubmitBar({ onSubmit, loading }: { onSubmit: (date: string) => void; loading: boolean }) {
  const [date, setDate] = useState(today());
  return (
    <div className="card mb-4 flex flex-wrap items-end gap-3 p-3">
      <Field label="Ngày trình tư vấn" required><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      <Button loading={loading} onClick={() => onSubmit(date)}>Trình tư vấn tất cả vị trí trong phiếu</Button>
      <p className="text-xs text-slate-500">Điều kiện: mỗi vị trí Đạt nghiệm thu nội bộ, biên bản nội bộ đã ký, có biên bản thử nghiệm nếu dự án yêu cầu.</p>
    </div>
  );
}

// ───── Các lần kiểm tra của một vị trí ─────

function PositionRounds({
  inspection,
  rounds,
  voided,
  fieldTestRequired,
  fieldTests,
  onChanged,
  onBlocked,
}: {
  inspection: InstallationInspection;
  rounds: InspectionRound[];
  voided: boolean;
  fieldTestRequired: boolean;
  fieldTests: number;
  onChanged: () => void;
  onBlocked: (e: ApiError) => void;
}) {
  const [idx, setIdx] = useState(rounds.length - 1);
  useEffect(() => setIdx(rounds.length - 1), [rounds.length]);
  const r = rounds[Math.min(idx, rounds.length - 1)];
  const p = r.position;
  const isLatest = r.id === rounds[rounds.length - 1].id;
  return (
    <Card
      title={
        <span className="flex flex-wrap items-center gap-2">
          <Link to={`/project/positions/${p.id}`} className="font-mono text-brand-700 hover:underline">{p.code}</Link>
          <StatusBadge map={QUALITY_STATUS} value={p.qualityStatus} />
          <StatusBadge map={SIGN_STATUS} value={p.signStatus} />
        </span>
      }
      actions={
        <div className="flex gap-1">
          {rounds.map((x, i) => (
            <button key={x.id} onClick={() => setIdx(i)} className={clsx('rounded-md border px-2 py-1 text-xs', i === idx ? 'border-brand-500 bg-brand-50 font-semibold text-brand-700' : 'border-slate-200 text-slate-600')}>
              {x.kind === 'SUPERVISOR' ? 'TVGS' : 'Lần'} {x.roundNo} · {ROUND_RESULT[x.result].label}
            </button>
          ))}
        </div>
      }
    >
      {fieldTestRequired && (
        <p className={clsx('mb-3 rounded-md p-2 text-xs', fieldTests ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800')}>
          Dự án yêu cầu biên bản thử nghiệm hiện trường cho hạng mục này: {fieldTests ? `đã có ${fieldTests} file` : 'chưa có — đính tại trang vị trí trước khi trình tư vấn'}.
        </p>
      )}
      {!isLatest && <p className="mb-3 rounded-md bg-slate-100 p-2 text-xs text-slate-600">Đang xem lần {r.roundNo} — kết quả lần này được giữ nguyên, không sửa được.</p>}
      <RoundView inspection={inspection} round={r} isLatest={isLatest} voided={voided} onChanged={onChanged} onBlocked={onBlocked} />
    </Card>
  );
}

function RoundView({ inspection, round: r, isLatest, voided, onChanged, onBlocked }: { inspection: InstallationInspection; round: InspectionRound; isLatest: boolean; voided: boolean; onChanged: () => void; onBlocked: (e: ApiError) => void }) {
  const { projectId, can } = useProject();
  const toast = useToast();
  const tItems = new Map((inspection.template?.items ?? []).map((t) => [t.id, t]));
  const editable = !voided && isLatest && r.result === 'PENDING' && r.kind === 'CHECK' && can('CHECKLIST_FILL');
  const [draft, setDraft] = useState(() => Object.fromEntries(r.items.map((i) => [i.templateItemId, { measuredValue: i.measuredValue?.toString() ?? '', passed: i.passed, note: i.note ?? '' }])));
  const [dirty, setDirty] = useState(false);
  const [conclude, setConclude] = useState<'PASS' | 'FAIL' | null>(null);
  const [supervisor, setSupervisor] = useState<'PASS' | 'FAIL' | null>(null);
  const [defectFor, setDefectFor] = useState<DefectDefaults | null>(null);
  const canRecordDefect = !voided && isLatest && r.result !== 'PASS' && can('DEFECT_CREATE');
  useEffect(() => {
    setDraft(Object.fromEntries(r.items.map((i) => [i.templateItemId, { measuredValue: i.measuredValue?.toString() ?? '', passed: i.passed, note: i.note ?? '' }])));
    setDirty(false);
  }, [r]);
  const post = (url: string, body?: unknown) => api.post(`/projects/${projectId}${url}`, body);
  const errHandler = (e: unknown) => (e instanceof ApiError && e.missing ? onBlocked(e) : toast.error(e));

  const save = useMutation({
    mutationFn: () =>
      api.put(`/projects/${projectId}/inspection-rounds/${r.id}/items`, {
        items: Object.entries(draft).map(([templateItemId, v]) => ({ templateItemId, measuredValue: v.measuredValue === '' ? null : Number(v.measuredValue), passed: v.passed, note: v.note })),
      }),
    onSuccess: () => {
      toast.success('Đã lưu checklist');
      setDirty(false);
      onChanged();
    },
    onError: errHandler,
  });
  const simple = useMutation({
    mutationFn: ({ url, body }: { url: string; body?: unknown; ok: string }) => post(url, body),
    onSuccess: (_x, v) => {
      toast.success(v.ok);
      onChanged();
    },
    onError: errHandler,
  });
  const setItem = (tid: string, patch: Partial<(typeof draft)[string]>) => {
    setDraft((s) => ({ ...s, [tid]: { ...s[tid], ...patch } }));
    setDirty(true);
  };

  const canResubmit = isLatest && r.kind === 'CHECK' && r.result === 'PASS' && r.position.qualityStatus === 'SUPERVISOR_REQUESTED_FIX';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <StatusBadge map={ROUND_RESULT} value={r.result} />
        {r.concludedAt && <span className="text-slate-500">{r.concludedByName} · {fmtDateTime(r.concludedAt)}</span>}
        {r.note && <span className="text-slate-600">— {r.note}</span>}
      </div>

      {r.kind === 'CHECK' && r.items.length > 0 && (
        <ul className="space-y-2">
          {r.items.map((it) => {
            const t = tItems.get(it.templateItemId);
            const v = draft[it.templateItemId];
            if (!t || !v) return null;
            return (
              <ItemCard
                key={it.id}
                t={t}
                item={it}
                value={v}
                editable={editable}
                onChange={(patch) => setItem(it.templateItemId, patch)}
                onPhoto={onChanged}
                defects={r.defects.filter((x) => x.description && it.passed === false).length}
                onRecordDefect={
                  canRecordDefect && v.passed === false
                    ? () => setDefectFor({ positionId: r.positionId, positionLabel: r.position.code, roundId: r.id, templateItemId: it.templateItemId, description: [t.name, v.note].filter(Boolean).join(': '), measuredValue: v.measuredValue === '' ? null : Number(v.measuredValue) })
                    : undefined
                }
              />
            );
          })}
        </ul>
      )}
      {r.kind === 'CHECK' && r.items.length === 0 && <p className="text-sm text-slate-500">Không có checklist — kết luận theo kiểm tra thực tế, ghi rõ nội dung trong ghi chú.</p>}

      <div className="rounded-md border border-slate-200">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600">
          <span>Lỗi ghi nhận ở lần này ({r.defects.length})</span>
          {canRecordDefect && (
            <Button size="sm" variant="secondary" onClick={() => setDefectFor({ positionId: r.positionId, positionLabel: r.position.code, roundId: r.id, source: r.kind === 'SUPERVISOR' ? 'SUPERVISOR' : undefined })}>
              {r.kind === 'SUPERVISOR' ? 'Ghi yêu cầu của tư vấn (lỗi)' : 'Ghi lỗi'}
            </Button>
          )}
        </div>
        {r.defects.length === 0 ? (
          <p className="px-3 py-2 text-xs text-slate-500">{r.kind === 'SUPERVISOR' ? 'Tư vấn yêu cầu khắc phục → ghi từng yêu cầu thành lỗi (nguồn: tư vấn) trước khi ghi nhận kết quả.' : 'Kết luận "Không đạt" cần ít nhất một lỗi.'}</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {r.defects.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-2 px-3 py-1.5 text-sm">
                <Link to={`/defects/${x.id}`} className="font-semibold text-brand-700 hover:underline">{x.code}</Link>
                <Badge tone={SEVERITY_TONE[x.severity.code] ?? 'gray'}>{x.severity.name}</Badge>
                <StatusBadge map={DEFECT_STATUS} value={x.status} />
                <span className="min-w-0 flex-1 truncate text-slate-600">{x.description}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {editable && (
        <div className="sticky bottom-0 -mx-4 flex flex-wrap gap-2 border-t border-slate-200 bg-white px-4 py-3">
          <Button variant="secondary" icon={<Save className="h-4 w-4" />} loading={save.isPending} disabled={!dirty} onClick={() => save.mutate()}>Lưu checklist</Button>
          {can('INSPECTION_CONCLUDE') && (
            <>
              <Button className="bg-emerald-600 hover:bg-emerald-700" icon={<CheckCircle2 className="h-4 w-4" />} disabled={dirty} onClick={() => setConclude('PASS')}>Kết luận Đạt</Button>
              <Button variant="danger" icon={<XCircle className="h-4 w-4" />} disabled={dirty} onClick={() => setConclude('FAIL')}>Kết luận Không đạt</Button>
            </>
          )}
          {dirty && <span className="self-center text-xs text-amber-700">Lưu checklist trước khi kết luận</span>}
        </div>
      )}

      {/* Kết quả tư vấn */}
      {!voided && isLatest && r.kind === 'SUPERVISOR' && r.result === 'PENDING' && (
        inspection.submittedAt ? (
          can('INSPECTION_CONCLUDE') && (
            <div className="flex flex-wrap gap-2 rounded-md bg-slate-50 p-3">
              <span className="w-full text-sm text-slate-600">Ghi nhận kết quả theo biên bản / văn bản có chữ ký tư vấn giám sát:</span>
              <Button className="bg-emerald-600 hover:bg-emerald-700" onClick={() => setSupervisor('PASS')}>Tư vấn: Đạt</Button>
              <Button variant="danger" onClick={() => setSupervisor('FAIL')}>Tư vấn: Yêu cầu khắc phục</Button>
            </div>
          )
        ) : (
          <p className="rounded-md bg-slate-50 p-3 text-sm text-slate-600">Chờ trình tư vấn (nút ở đầu trang).</p>
        )
      )}

      {/* Khắc phục & kiểm tra lại */}
      {!voided && isLatest && r.result === 'FAIL' && (
        <FixBox round={r} onReported={onChanged} onRecheck={() => simple.mutate({ url: `/inspection-rounds/${r.id}/recheck`, ok: `Đã tạo lần kiểm tra ${r.roundNo + 1}` })} onError={errHandler} />
      )}
      {!isLatest && r.fixReportedAt && <p className="text-sm text-slate-600">Đã báo khắc phục {fmtDateTime(r.fixReportedAt)}: {r.fixNote}</p>}

      {!voided && canResubmit && can('INSPECTION_CREATE') && (
        <div className="flex flex-wrap items-center gap-2 rounded-md bg-blue-50 p-3 text-sm">
          QA/QC đã kiểm tra lại đạt yêu cầu của tư vấn.
          <Button size="sm" onClick={() => simple.mutate({ url: `/inspection-rounds/${r.id}/resubmit`, body: { submittedAt: today() }, ok: 'Đã trình lại tư vấn' })}>Trình lại tư vấn (hôm nay)</Button>
        </div>
      )}

      {conclude && <ConcludeModal round={r} result={conclude} onClose={() => setConclude(null)} onDone={onChanged} onBlocked={onBlocked} />}
      {supervisor && <SupervisorModal round={r} result={supervisor} onClose={() => setSupervisor(null)} onDone={onChanged} onBlocked={onBlocked} />}
      {defectFor && <DefectFormModal defaults={defectFor} onClose={() => setDefectFor(null)} onCreated={onChanged} />}
    </div>
  );
}

function ItemCard({
  t,
  item,
  value,
  editable,
  onChange,
  onPhoto,
  onRecordDefect,
}: {
  onRecordDefect?: () => void;
  defects?: number;
  t: ChecklistItemTemplate;
  item: InspectionRound['items'][number];
  value: { measuredValue: string; passed: boolean | null; note: string };
  editable: boolean;
  onChange: (patch: Partial<{ measuredValue: string; passed: boolean | null; note: string }>) => void;
  onPhoto: () => void;
}) {
  const measured = t.resultType !== 'PASS_FAIL';
  // Gợi ý theo dung sai đã nhập (nếu có) — chỉ gợi ý, người kiểm tra bấm Đạt/Không đạt
  const suggestion = (() => {
    if (!measured || value.measuredValue === '' || t.requiredValue == null || (t.toleranceMinus == null && t.tolerancePlus == null)) return null;
    const v = Number(value.measuredValue);
    return v >= t.requiredValue - (t.toleranceMinus ?? 0) && v <= t.requiredValue + (t.tolerancePlus ?? 0);
  })();
  return (
    <li className={clsx('rounded-md border p-3', value.passed === false ? 'border-red-200 bg-red-50/40' : value.passed ? 'border-emerald-200' : 'border-slate-200')}>
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-[180px] flex-1">
          <div className="font-medium text-slate-900">
            {t.name}
            {t.mustPass && <span className="ml-1 text-xs text-red-600">* bắt buộc đạt</span>}
          </div>
          <div className="text-xs text-slate-500">
            Nguồn: {t.source ? `${t.source.document.code} Rev.${t.source.revision}` : '—'} · {t.sourceClause}
            {measured && ` · Yêu cầu: ${toleranceText(t)}`}
          </div>
        </div>
        <PhotoButton entityId={item.id} count={item.photoCount} required={t.photoRequired} disabled={!editable} onDone={onPhoto} />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {measured && (
          <div className="flex items-center gap-1">
            <input
              type="number"
              inputMode="decimal"
              step="any"
              className="input w-28 py-2 text-base"
              placeholder="Giá trị đo"
              value={value.measuredValue}
              disabled={!editable}
              onChange={(e) => onChange({ measuredValue: e.target.value })}
              aria-label={`Giá trị đo ${t.name}`}
            />
            {t.unit && <span className="text-sm text-slate-500">{t.unit}</span>}
          </div>
        )}
        {suggestion !== null && <Badge tone={suggestion ? 'green' : 'red'}>Gợi ý: {suggestion ? 'trong dung sai' : 'ngoài dung sai'}</Badge>}
        <div className="flex gap-1">
          <button
            disabled={!editable}
            onClick={() => onChange({ passed: true })}
            className={clsx('rounded-md border px-4 py-2 text-sm font-medium', value.passed === true ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-300 text-slate-700', !editable && 'opacity-70')}
          >
            Đạt
          </button>
          <button
            disabled={!editable}
            onClick={() => onChange({ passed: false })}
            className={clsx('rounded-md border px-4 py-2 text-sm font-medium', value.passed === false ? 'border-red-600 bg-red-600 text-white' : 'border-slate-300 text-slate-700', !editable && 'opacity-70')}
          >
            Không đạt
          </button>
        </div>
        {(value.passed === false || value.note) && (
          <input className="input min-w-[200px] flex-1 py-2" placeholder="Mô tả nội dung không đạt / ghi chú" value={value.note} disabled={!editable} onChange={(e) => onChange({ note: e.target.value })} />
        )}
        {onRecordDefect && item.passed === false && (
          <Button size="sm" variant="danger" onClick={onRecordDefect}>Ghi lỗi</Button>
        )}
      </div>
    </li>
  );
}

/** Chụp ảnh trực tiếp từ camera (điện thoại) gắn vào tiêu chí / lần kiểm tra; ghi giờ chụp, GPS nếu có. */
function PhotoButton({ entityId, entityType = 'inspection_item', kind = 'DURING', count, required, disabled, onDone }: { entityId: string; entityType?: string; kind?: string; count: number; required?: boolean; disabled?: boolean; onDone: () => void }) {
  const { projectId } = useProject();
  const toast = useToast();
  const ref = useRef<HTMLInputElement>(null);
  const [view, setView] = useState(false);
  const upload = useMutation({
    mutationFn: async (files: FileList) => {
      const pos = await new Promise<GeolocationPosition | null>((res) => (navigator.geolocation ? navigator.geolocation.getCurrentPosition(res, () => res(null), { timeout: 4000 }) : res(null)));
      const fd = new FormData();
      fd.append('entityType', entityType);
      fd.append('entityId', entityId);
      fd.append('kind', kind);
      fd.append('takenAt', new Date().toISOString());
      if (pos) {
        fd.append('gpsLat', String(pos.coords.latitude));
        fd.append('gpsLng', String(pos.coords.longitude));
      }
      Array.from(files).forEach((f) => fd.append('files', f));
      return api.upload(`/projects/${projectId}/attachments`, fd);
    },
    onSuccess: () => {
      toast.success('Đã tải ảnh');
      onDone();
    },
    onError: toast.error,
  });
  return (
    <div className="flex items-center gap-1">
      <button className={clsx('flex items-center gap-1 rounded-md border px-2 py-1.5 text-xs', required && count === 0 ? 'border-amber-400 text-amber-800' : 'border-slate-300 text-slate-600')} onClick={() => setView(true)} title="Xem ảnh">
        <Images className="h-4 w-4" /> {count}{required && count === 0 ? ' (bắt buộc)' : ''}
      </button>
      {!disabled && (
        <button className="flex items-center gap-1 rounded-md bg-brand-600 px-2 py-1.5 text-xs text-white hover:bg-brand-700" onClick={() => ref.current?.click()} disabled={upload.isPending}>
          <Camera className="h-4 w-4" /> {upload.isPending ? '...' : 'Chụp'}
        </button>
      )}
      <input ref={ref} type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => { if (e.target.files?.length) upload.mutate(e.target.files); e.target.value = ''; }} />
      <Modal open={view} onClose={() => setView(false)} title="Ảnh" size="lg">
        <AttachmentsPanel entityType={entityType} entityId={entityId} kinds={[kind]} canUpload={!disabled} />
      </Modal>
    </div>
  );
}

function FixBox({ round: r, onReported, onRecheck, onError }: { round: InspectionRound; onReported: () => void; onRecheck: () => void; onError: (e: unknown) => void }) {
  const { projectId, can } = useProject();
  const toast = useToast();
  const [fixNote, setFixNote] = useState('');
  const report = useMutation({
    mutationFn: () => api.post(`/projects/${projectId}/inspection-rounds/${r.id}/report-fix`, { fixNote }),
    onSuccess: () => {
      toast.success('Đã báo khắc phục — chờ QA/QC kiểm tra lại');
      onReported();
    },
    onError,
  });
  return (
    <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm">
      <div className="mb-2 font-semibold text-amber-900">{r.kind === 'SUPERVISOR' ? 'Tư vấn yêu cầu khắc phục' : 'Không đạt — cần khắc phục'}</div>
      {!r.fixReportedAt ? (
        <div className="space-y-2">
          <p className="text-amber-900">
            Từng lỗi đi qua: giao việc → khắc phục (biện pháp + ảnh sau khắc phục) → <b>Chờ kiểm tra lại</b>. Khi mọi lỗi đã ở "Chờ kiểm tra lại", báo đã khắc phục cho vị trí:
            {' '}
            {r.defects.filter((x) => !['AWAITING_RECHECK', 'FIXED', 'CLOSED'].includes(x.status)).length === 0 ? <b>đủ điều kiện</b> : <>còn {r.defects.filter((x) => !['AWAITING_RECHECK', 'FIXED', 'CLOSED'].includes(x.status)).map((x) => x.code).join(', ')}</>}
          </p>
          {can('DEFECT_FIX_UPDATE') && (
            <>
              <textarea className="input" placeholder="Tóm tắt biện pháp khắc phục cho vị trí" value={fixNote} onChange={(e) => setFixNote(e.target.value)} />
              <Button size="sm" loading={report.isPending} onClick={() => report.mutate()}>Báo đã khắc phục vị trí</Button>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <p>Đã báo khắc phục {fmtDateTime(r.fixReportedAt)}: {r.fixNote}. Lần kiểm tra lại chỉ Đạt được khi QA/QC đã kiểm tra lại đạt từng lỗi.</p>
          {can('INSPECTION_CREATE') && <Button size="sm" icon={<RotateCcw className="h-4 w-4" />} onClick={onRecheck}>Kiểm tra lại (tạo lần {r.roundNo + 1})</Button>}
        </div>
      )}
    </div>
  );
}

function ConcludeModal({ round: r, result, onClose, onDone, onBlocked }: { round: InspectionRound; result: 'PASS' | 'FAIL'; onClose: () => void; onDone: () => void; onBlocked: (e: ApiError) => void }) {
  const { projectId } = useProject();
  const toast = useToast();
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState(false);
  const mu = useMutation({
    mutationFn: () => api.post(`/projects/${projectId}/inspection-rounds/${r.id}/conclude`, { result, note, confirm }),
    onSuccess: () => {
      toast.success(`Đã kết luận ${r.position.code}: ${result === 'PASS' ? 'Đạt' : 'Không đạt'}`);
      onDone();
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.missing) {
        onClose();
        onBlocked(e);
      } else toast.error(e);
    },
  });
  return (
    <Modal open onClose={onClose} title={`Kết luận ${r.position.code} — lần ${r.roundNo}: ${result === 'PASS' ? 'Đạt' : 'Không đạt'}`} size="sm" footer={<><Button variant="secondary" onClick={onClose}>Huỷ bỏ</Button><Button variant={result === 'PASS' ? 'primary' : 'danger'} loading={mu.isPending} disabled={!confirm} onClick={() => mu.mutate()}>Kết luận</Button></>}>
      <div className="space-y-3 text-sm">
        <Field label="Ghi chú"><textarea className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <label className="flex items-start gap-2 rounded-md bg-amber-50 p-2 text-amber-900">
          <input type="checkbox" className="mt-0.5" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
          Tôi là người kiểm tra và xác nhận kết luận theo kiểm tra thực tế, bản vẽ và tiêu chí đã duyệt.
        </label>
      </div>
    </Modal>
  );
}

function SupervisorModal({ round: r, result, onClose, onDone, onBlocked }: { round: InspectionRound; result: 'PASS' | 'FAIL'; onClose: () => void; onDone: () => void; onBlocked: (e: ApiError) => void }) {
  const { projectId } = useProject();
  const toast = useToast();
  const [note, setNote] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const mu = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append('payload', JSON.stringify({ result, note }));
      files.forEach((f) => fd.append('files', f));
      return api.upload(`/projects/${projectId}/inspection-rounds/${r.id}/supervisor-result`, fd);
    },
    onSuccess: () => {
      toast.success('Đã ghi nhận kết quả tư vấn');
      onDone();
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.missing) {
        onClose();
        onBlocked(e);
      } else toast.error(e);
    },
  });
  return (
    <Modal open onClose={onClose} title={`Kết quả tư vấn — ${r.position.code}: ${result === 'PASS' ? 'Đạt' : 'Yêu cầu khắc phục'}`} footer={<><Button variant="secondary" onClick={onClose}>Huỷ bỏ</Button><Button loading={mu.isPending} onClick={() => mu.mutate()}>Lưu</Button></>}>
      <div className="space-y-3 text-sm">
        <Field label="Biên bản / văn bản có chữ ký tư vấn" hint="Bắt buộc với lần ghi nhận đầu tiên của phiếu">
          <input type="file" multiple accept=".pdf,image/*" className="input py-1.5" onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
        </Field>
        {result === 'FAIL' && (r.defects.filter((x) => x.source === 'SUPERVISOR').length === 0 ? (
          <p className="rounded-md bg-red-50 p-2 text-red-800">Chưa ghi yêu cầu của tư vấn thành lỗi. Đóng cửa sổ này, bấm "Ghi yêu cầu của tư vấn (lỗi)" trước.</p>
        ) : (
          <p className="rounded-md bg-slate-50 p-2 text-slate-700">Yêu cầu đã ghi thành lỗi: {r.defects.filter((x) => x.source === 'SUPERVISOR').map((x) => x.code).join(', ')}</p>
        ))}
        <Field label={result === 'FAIL' ? 'Ghi chú chung' : 'Ghi chú'}>
          <textarea className="input" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function SignModal({ id, roles, onClose, onDone }: { id: string; roles: string[]; onClose: () => void; onDone: () => void }) {
  const { projectId } = useProject();
  const toast = useToast();
  const [f, setF] = useState({ signerName: '', organization: '', signRole: roles[0] ?? 'PREPARED', signedAt: today(), method: 'WET_SCAN' });
  const [file, setFile] = useState<File | null>(null);
  const mu = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append('payload', JSON.stringify(f));
      if (file) fd.append('file', file);
      return api.upload<{ signStatus: string }>(`/projects/${projectId}/installation-inspections/${id}/signatures`, fd);
    },
    onSuccess: (r) => {
      toast.success(`Đã ghi nhận chữ ký — biên bản: ${MINUTES_SIGN_STATUS[r.signStatus].label}`);
      onDone();
      onClose();
    },
    onError: toast.error,
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open onClose={onClose} title="Ghi nhận chữ ký" footer={<><Button variant="secondary" onClick={onClose}>Huỷ bỏ</Button><Button loading={mu.isPending} onClick={() => mu.mutate()}>Lưu</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Người ký" required><input className="input" value={f.signerName} onChange={set('signerName')} autoFocus /></Field>
        <Field label="Vai trò ký" required>
          <select className="input" value={f.signRole} onChange={set('signRole')}>
            {Object.entries(SIGN_ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}{roles.includes(k) ? ' (bắt buộc)' : ''}</option>)}
          </select>
        </Field>
        <Field label="Đơn vị"><input className="input" value={f.organization} onChange={set('organization')} /></Field>
        <Field label="Ngày ký" required><input type="date" className="input" value={f.signedAt} onChange={set('signedAt')} /></Field>
        <Field label="Hình thức">
          <select className="input" value={f.method} onChange={set('method')}>
            {Object.entries(SIGN_METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Bản scan biên bản"><input type="file" accept=".pdf,image/*" className="input py-1.5" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
      </div>
    </Modal>
  );
}
