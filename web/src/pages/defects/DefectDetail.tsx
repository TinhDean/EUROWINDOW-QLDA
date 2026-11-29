import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import clsx from 'clsx';
import { AlertTriangle, ArrowLeft, Ban } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useProject } from '../../lib/project';
import { useToast } from '../../components/Toast';
import { AttachmentsPanel } from '../../components/Attachments';
import { Badge, Button, Card, ErrorBox, Field, MissingList, Modal, PageHeader, Spinner, StatusBadge } from '../../components/ui';
import { DEFECT_SOURCE, DEFECT_STATUS, ROLE_LABELS, SEVERITY_TONE, STAGE, fmtDate, fmtDateTime } from '../../lib/labels';
import type { Category, DefectItem, Org } from '../../lib/types';

interface Detail {
  defect: DefectItem;
  history: { id: string; fromStatus?: string | null; toStatus: string; userName?: string | null; role?: string | null; note?: string | null; createdAt: string }[];
  photos: Record<string, number>;
  templateItem?: { name: string; sourceClause: string } | null;
  createdByName?: string;
}

type Act = 'REPORT' | 'START' | 'SUBMIT_FIX' | 'RECHECK' | 'CLOSE' | 'VOID';
const ACTIONS: Record<string, { action: Act; label: string; perm: string; variant?: 'danger' | 'secondary' }[]> = {
  NEW: [{ action: 'REPORT', label: 'Báo cáo & giao việc', perm: 'DEFECT_ASSIGN' }],
  REPORTED: [{ action: 'START', label: 'Bắt đầu khắc phục', perm: 'DEFECT_FIX_UPDATE' }],
  IN_PROGRESS: [{ action: 'SUBMIT_FIX', label: 'Báo đã khắc phục', perm: 'DEFECT_FIX_UPDATE' }],
  AWAITING_RECHECK: [{ action: 'RECHECK', label: 'Kiểm tra lại', perm: 'DEFECT_RECHECK_CLOSE' }],
  FIXED: [{ action: 'CLOSE', label: 'Đóng lỗi', perm: 'DEFECT_RECHECK_CLOSE' }],
};

export function DefectDetailPage() {
  const { id } = useParams();
  const { projectId, can } = useProject();
  const qc = useQueryClient();
  const toast = useToast();
  const [doing, setDoing] = useState<Act | null>(null);
  const [editing, setEditing] = useState(false);
  const q = useQuery({ queryKey: ['defects', projectId, 'detail', id], queryFn: () => api.get<Detail>(`/projects/${projectId}/defects/${id}`) });
  const refresh = () => ['defects', 'stats', 'attachments', 'installation-inspection', 'position'].forEach((k) => qc.invalidateQueries({ queryKey: [k, projectId] }));
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBox error={q.error} />;
  const { defect: d, history, templateItem, createdByName } = q.data!;
  const done = d.status === 'CLOSED' || d.status === 'VOIDED';
  const actions = (ACTIONS[d.status] ?? []).filter((a) => can(a.perm));

  return (
    <div>
      <Link to="/defects" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700"><ArrowLeft className="h-4 w-4" /> Danh sách lỗi</Link>
      <PageHeader
        title={`Lỗi ${d.code}`}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge map={DEFECT_STATUS} value={d.status} />
            <Badge tone={SEVERITY_TONE[d.severity.code] ?? 'gray'}>{d.severity.name}</Badge>
            <StatusBadge map={DEFECT_SOURCE} value={d.source} />
            {d.blocksSubmission && !done && <Badge tone="red"><Ban className="h-3 w-3" /> Chặn trình tư vấn</Badge>}
            {d.overdue && <Badge tone="red"><AlertTriangle className="h-3 w-3" /> Quá hạn</Badge>}
          </span>
        }
        actions={
          <>
            {actions.map((a) => <Button key={a.action} size="sm" onClick={() => setDoing(a.action)}>{a.label}</Button>)}
            {!done && (can('DEFECT_ASSIGN') || (d.status === 'NEW' && can('DEFECT_CREATE'))) && <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>Sửa / giao việc</Button>}
            {!done && can('DEFECT_VOID') && <Button size="sm" variant="ghost" onClick={() => setDoing('VOID')}>Huỷ (ghi nhầm)</Button>}
          </>
        }
      />
      {d.status === 'VOIDED' && <div className="mb-4 rounded-md bg-slate-700 px-4 py-2 text-sm text-white">Đã huỷ: {d.voidReason}</div>}

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          <Card title="Nội dung lỗi">
            <p className="text-base text-slate-900">{d.description}</p>
            <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              <Info label="Vị trí" value={<Link className="font-mono text-brand-700 hover:underline" to={`/project/positions/${d.position.id}`}>{d.position.code}</Link>} />
              <Info label="Block / tầng / phòng" value={`Block ${d.position.block.code} · ${d.position.floor.name} · ${d.position.area.code}`} />
              <Info label="Hạng mục / mã SP" value={`${d.position.productType.workItem.name} · ${d.position.productType.code}`} />
              <Info label="Điểm lỗi" value={d.locationNote} />
              <Info label="Loại lỗi" value={d.type ? `${d.type.groupName ? `${d.type.groupName} · ` : ''}${d.type.name}` : null} />
              <Info label="Giá trị đo" value={d.measuredValue?.toString()} />
              <Info label="Nguyên nhân" value={d.cause} />
              <Info
                label="Phát hiện từ"
                value={
                  d.round ? (
                    <Link className="text-brand-700 hover:underline" to={`/inspections/installation/${d.round.inspection.id}`}>
                      Phiếu {d.round.inspection.code} · {STAGE[d.round.inspection.stage]?.label} · {d.round.kind === 'SUPERVISOR' ? 'kết quả TVGS' : `lần ${d.round.roundNo}`}
                    </Link>
                  ) : (
                    'Ghi nhận trực tiếp'
                  )
                }
              />
              {templateItem && <Info label="Tiêu chí không đạt" value={`${templateItem.name} (${templateItem.sourceClause})`} />}
              <Info label="Người ghi nhận / ngày" value={`${createdByName ?? '—'} · ${fmtDate(d.detectedAt)}`} />
            </dl>
          </Card>
          <Card title="Ảnh lỗi"><AttachmentsPanel entityType="defect" entityId={d.id} kinds={['DEFECT']} canUpload={!done && can('DEFECT_CREATE')} /></Card>
          <Card title="Khắc phục">
            <dl className="mb-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              <Info label="Biện pháp khắc phục" value={d.fixMeasure} />
              <Info label="Báo đã khắc phục" value={fmtDateTime(d.fixReportedAt)} />
              <Info label="Số lần khắc phục lại" value={String(d.fixCount)} />
              <Info label="Kiểm tra lại gần nhất" value={d.lastRecheckAt ? `${fmtDateTime(d.lastRecheckAt)} — ${d.lastRecheckResult === 'PASS' ? 'Đạt' : 'Không đạt'}` : null} />
            </dl>
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Ảnh sau khắc phục</div>
            <AttachmentsPanel entityType="defect" entityId={d.id} kinds={['AFTER_FIX']} canUpload={false} />
            {(d.rechecks?.length ?? 0) > 0 && (
              <>
                <div className="mt-4 text-xs font-semibold uppercase tracking-wide text-slate-500">Lịch sử kiểm tra lại</div>
                <ul className="mt-1 divide-y divide-slate-100 rounded-md border border-slate-200 text-sm">
                  {d.rechecks!.map((r) => (
                    <li key={r.id} className="flex flex-wrap gap-2 px-3 py-1.5">
                      Lần {r.no}: <Badge tone={r.result === 'PASS' ? 'green' : 'red'}>{r.result === 'PASS' ? 'Đạt' : 'Không đạt'}</Badge>
                      <span className="text-slate-500">{r.checkedByName} · {fmtDateTime(r.checkedAt)}</span>
                      {r.note && <span className="text-slate-600">— {r.note}</span>}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {d.source === 'SUPERVISOR' && (
              <>
                <div className="mt-4 text-xs font-semibold uppercase tracking-wide text-slate-500">Biên bản xác nhận của tư vấn (bắt buộc khi đóng)</div>
                <AttachmentsPanel entityType="defect" entityId={d.id} kinds={['APPROVED']} canUpload={false} />
              </>
            )}
          </Card>
        </div>
        <div className="space-y-5">
          <Card title="Giao việc">
            <dl className="space-y-2 text-sm">
              <Info label="Đơn vị chịu trách nhiệm" value={d.responsibleOrg?.name ?? d.responsibleText} />
              <Info label="Người phụ trách xử lý" value={d.assignee?.fullName} />
              <Info label="Hạn khắc phục" value={<span className={clsx(d.overdue && 'font-semibold text-red-700')}>{fmtDate(d.dueDate)}{d.overdue ? ' (quá hạn)' : ''}</span>} />
              <Info label="Chặn trình tư vấn" value={d.blocksSubmission ? 'Có' : 'Không'} />
            </dl>
          </Card>
          <Card title="Lịch sử xử lý">
            <ol className="relative space-y-3 border-l border-slate-200 pl-4">
              {history.map((h) => (
                <li key={h.id} className="text-sm">
                  <span className="absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full border-2 border-white bg-brand-500" />
                  <div className="font-medium text-slate-800">{h.fromStatus ? DEFECT_STATUS[h.fromStatus]?.label : 'Ghi nhận'} → {DEFECT_STATUS[h.toStatus]?.label}</div>
                  <div className="text-xs text-slate-500">{h.userName} ({ROLE_LABELS[h.role ?? ''] ?? h.role}) · {fmtDateTime(h.createdAt)}</div>
                  {h.note && <div className="text-xs text-slate-600">{h.note}</div>}
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
      {doing && <ActionModal defect={d} action={doing} onClose={() => setDoing(null)} onDone={() => { refresh(); toast.success('Đã cập nhật lỗi'); }} />}
      {editing && <EditModal defect={d} onClose={() => setEditing(false)} onDone={refresh} />}
    </div>
  );
}

function Info({ label, value }: { label: string; value?: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <dt className="w-40 shrink-0 text-slate-500">{label}</dt>
      <dd className="min-w-0 break-words text-slate-800">{value || '—'}</dd>
    </div>
  );
}

function ActionModal({ defect: d, action, onClose, onDone }: { defect: DefectItem; action: Act; onClose: () => void; onDone: () => void }) {
  const { projectId } = useProject();
  const [fixMeasure, setFixMeasure] = useState(d.fixMeasure ?? '');
  const [recheckResult, setRecheckResult] = useState<'PASS' | 'FAIL' | ''>('');
  const [reason, setReason] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [err, setErr] = useState<ApiError | Error | null>(null);
  const mu = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append('payload', JSON.stringify({ action, fixMeasure, recheckResult: recheckResult || null, reason, note: reason }));
      files.forEach((f) => fd.append('files', f));
      return api.upload(`/projects/${projectId}/defects/${d.id}/transition`, fd);
    },
    onSuccess: () => {
      onDone();
      onClose();
    },
    onError: (e) => setErr(e as Error),
  });
  const title = { REPORT: 'Báo cáo & giao việc', START: 'Bắt đầu khắc phục', SUBMIT_FIX: 'Báo đã khắc phục', RECHECK: 'QA/QC kiểm tra lại', CLOSE: 'Đóng lỗi', VOID: 'Huỷ lỗi ghi nhầm' }[action];
  return (
    <Modal open onClose={onClose} title={`${title} — ${d.code}`} footer={<><Button variant="secondary" onClick={onClose}>Huỷ bỏ</Button><Button variant={action === 'VOID' ? 'danger' : 'primary'} loading={mu.isPending} onClick={() => { setErr(null); mu.mutate(); }}>Xác nhận</Button></>}>
      <div className="space-y-3 text-sm">
        {action === 'REPORT' && <p className="text-slate-600">Cần đã có đơn vị chịu trách nhiệm, người xử lý và hạn khắc phục (dùng "Sửa / giao việc" nếu chưa có).</p>}
        {action === 'SUBMIT_FIX' && (
          <>
            <Field label="Biện pháp khắc phục" required><textarea className="input" value={fixMeasure} onChange={(e) => setFixMeasure(e.target.value)} /></Field>
            <Field label="Ảnh sau khắc phục" required><input type="file" accept="image/*" capture="environment" multiple className="input py-1.5" onChange={(e) => setFiles(Array.from(e.target.files ?? []))} /></Field>
          </>
        )}
        {action === 'RECHECK' && (
          <>
            <div className="flex gap-2">
              <button className={clsx('rounded-md border px-4 py-2 font-medium', recheckResult === 'PASS' ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-300')} onClick={() => setRecheckResult('PASS')}>Đạt</button>
              <button className={clsx('rounded-md border px-4 py-2 font-medium', recheckResult === 'FAIL' ? 'border-red-600 bg-red-600 text-white' : 'border-slate-300')} onClick={() => setRecheckResult('FAIL')}>Không đạt</button>
            </div>
            <Field label={recheckResult === 'FAIL' ? 'Nội dung chưa đạt' : 'Ghi chú'} required={recheckResult === 'FAIL'}><textarea className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
            <Field label="Ảnh kiểm tra lại (nếu có)"><input type="file" accept="image/*" capture="environment" multiple className="input py-1.5" onChange={(e) => setFiles(Array.from(e.target.files ?? []))} /></Field>
          </>
        )}
        {action === 'CLOSE' && d.source === 'SUPERVISOR' && (
          <Field label="Biên bản xác nhận của tư vấn" required><input type="file" accept=".pdf,image/*" multiple className="input py-1.5" onChange={(e) => setFiles(Array.from(e.target.files ?? []))} /></Field>
        )}
        {action === 'VOID' && <Field label="Lý do huỷ" required><textarea className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>}
        {err && (
          <div className="rounded-md border border-red-200 bg-red-50 p-3 text-red-800">
            {err.message}
            {err instanceof ApiError && <MissingList missing={err.missing?.filter((m) => m.code !== 'invalidTransition')} />}
          </div>
        )}
      </div>
    </Modal>
  );
}

function EditModal({ defect: d, onClose, onDone }: { defect: DefectItem; onClose: () => void; onDone: () => void }) {
  const { projectId, can } = useProject();
  const toast = useToast();
  const sevQ = useQuery({ queryKey: ['categories', 'DEFECT_SEVERITY'], queryFn: () => api.get<{ items: Category[] }>('/categories', { type: 'DEFECT_SEVERITY', active: true }) });
  const typeQ = useQuery({ queryKey: ['categories', 'DEFECT_TYPE'], queryFn: () => api.get<{ items: Category[] }>('/categories', { type: 'DEFECT_TYPE', active: true }) });
  const orgQ = useQuery({ queryKey: ['organizations'], queryFn: () => api.get<{ items: Org[] }>('/organizations') });
  const memQ = useQuery({ queryKey: ['members', projectId], queryFn: () => api.get<{ items: { active: boolean; user: { id: string; fullName: string } }[] }>(`/projects/${projectId}/members`) });
  const assign = can('DEFECT_ASSIGN');
  const [f, setF] = useState({
    description: d.description,
    locationNote: d.locationNote ?? '',
    cause: d.cause ?? '',
    typeId: d.type?.id ?? '',
    severityId: d.severity.id,
    responsibleOrgId: d.responsibleOrgId ?? '',
    responsibleText: d.responsibleText ?? '',
    assigneeId: d.assigneeId ?? '',
    dueDate: d.dueDate ? d.dueDate.slice(0, 10) : '',
    blocksSubmission: d.blocksSubmission,
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const mu = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = { description: f.description, locationNote: f.locationNote, cause: f.cause, typeId: f.typeId, severityId: f.severityId };
      if (assign) Object.assign(body, { responsibleOrgId: f.responsibleOrgId, responsibleText: f.responsibleText, assigneeId: f.assigneeId, dueDate: f.dueDate || null });
      if (can('DEFECT_RECHECK_CLOSE') && f.blocksSubmission !== d.blocksSubmission) body.blocksSubmission = f.blocksSubmission;
      return api.put(`/projects/${projectId}/defects/${d.id}`, body);
    },
    onSuccess: () => {
      toast.success('Đã lưu');
      onDone();
      onClose();
    },
    onError: toast.error,
  });
  return (
    <Modal open onClose={onClose} title={`Sửa / giao việc — ${d.code}`} size="lg" footer={<><Button variant="secondary" onClick={onClose}>Huỷ bỏ</Button><Button loading={mu.isPending} onClick={() => mu.mutate()}>Lưu</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Mô tả" className="sm:col-span-2"><textarea className="input" value={f.description} onChange={set('description')} /></Field>
        <Field label="Điểm lỗi"><input className="input" value={f.locationNote} onChange={set('locationNote')} /></Field>
        <Field label="Nguyên nhân"><input className="input" value={f.cause} onChange={set('cause')} /></Field>
        <Field label="Mức độ">
          <select className="input" value={f.severityId} onChange={set('severityId')}>{sevQ.data?.items.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        </Field>
        <Field label="Loại lỗi">
          <select className="input" value={f.typeId} onChange={set('typeId')}><option value="">—</option>{typeQ.data?.items.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
        </Field>
        {assign && (
          <>
            <Field label="Đơn vị chịu trách nhiệm">
              <select className="input" value={f.responsibleOrgId} onChange={set('responsibleOrgId')}>
                <option value="">—</option>
                {orgQ.data?.items.filter((o) => ['INSTALLATION_TEAM', 'SUPPLIER', 'GENERAL_CONTRACTOR', 'OTHER'].includes(o.type)).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </Field>
            <Field label="Hoặc ghi tên đơn vị"><input className="input" value={f.responsibleText} onChange={set('responsibleText')} /></Field>
            <Field label="Người phụ trách xử lý">
              <select className="input" value={f.assigneeId} onChange={set('assigneeId')}><option value="">—</option>{memQ.data?.items.filter((m) => m.active).map((m) => <option key={m.user.id} value={m.user.id}>{m.user.fullName}</option>)}</select>
            </Field>
            <Field label="Hạn khắc phục"><input type="date" className="input" value={f.dueDate} onChange={set('dueDate')} /></Field>
          </>
        )}
        {can('DEFECT_RECHECK_CLOSE') && (
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" checked={f.blocksSubmission} disabled={d.severity.code === 'CRITICAL'} onChange={(e) => setF({ ...f, blocksSubmission: e.target.checked })} />
            Chặn trình tư vấn {d.severity.code === 'CRITICAL' && '(luôn bật với mức Nghiêm trọng)'}
          </label>
        )}
      </div>
    </Modal>
  );
}
