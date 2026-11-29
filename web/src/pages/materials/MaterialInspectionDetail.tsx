import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import clsx from 'clsx';
import { ArrowLeft, Ban, CheckCircle2, ChevronDown, ChevronRight, Circle, FileSearch, MessageSquareWarning, Plus, Printer, Trash2 } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useProject } from '../../lib/project';
import { useToast } from '../../components/Toast';
import { Badge, Button, Card, ConfirmDialog, ErrorBox, Field, MissingList, Modal, PageHeader, Spinner, StatusBadge } from '../../components/ui';
import { AttachmentsPanel } from '../../components/Attachments';
import {
  APPROVAL_GROUP,
  DISPOSITION_STATUS,
  DISPOSITION_TYPE,
  DOC_STATUS,
  LINE_RESULT,
  LOT_USABILITY,
  MAT_INSPECTION_STATUS,
  MINUTES_SIGN_STATUS,
  ROLE_LABELS,
  SIGN_METHOD,
  SIGN_ROLE_LABELS,
  SUPERVISOR_STATUS,
  fmtDate,
  fmtDateTime,
  fmtQty,
} from '../../lib/labels';
import type { Disposition, MaterialInspection, MaterialLine, Signature } from '../../lib/types';

export interface RefItem {
  id: string;
  documentVersionId: string;
  isOpen: boolean;
  version: {
    id: string;
    revision: string;
    status: string;
    approvalGroup?: string | null;
    approvalCode?: string | null;
    approvalComments?: string | null;
    document: { id: string; code: string; name: string; type: { code: string; name: string } };
  } | null;
}

export interface MaterialDetail {
  inspection: MaterialInspection;
  references: RefItem[];
  signatures: Signature[];
  requiredRoles: string[];
  missingRoles: string[];
  suggestedConclusion: string | null;
  lotRequiresSupervisor: boolean;
  history: { id: string; entityType: string; field: string; fromStatus?: string | null; toStatus: string; userName?: string | null; role?: string | null; note?: string | null; createdAt: string; lineName?: string }[];
}

const FIELD_MAP: Record<string, Record<string, { label: string }>> = {
  inspectionStatus: MAT_INSPECTION_STATUS,
  signStatus: MINUTES_SIGN_STATUS,
  approvalStatus: SUPERVISOR_STATUS,
  result: LINE_RESULT,
};
const FIELD_LABEL: Record<string, string> = { inspectionStatus: 'Kiểm tra', signStatus: 'Biên bản', approvalStatus: 'Tư vấn', result: 'Kết quả dòng', voided: 'Huỷ phiếu' };
const today = () => new Date().toISOString().slice(0, 10);
const sumActive = (ds?: Disposition[]) => (ds ?? []).filter((d) => d.status !== 'VOIDED').reduce((s, d) => s + d.quantity, 0);

export function MaterialInspectionDetailPage() {
  const { id } = useParams();
  const { projectId, can } = useProject();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [blockedErr, setBlockedErr] = useState<ApiError | null>(null);
  const [modal, setModal] = useState<ReactNode>(null);
  const [voiding, setVoiding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [voidReason, setVoidReason] = useState('');
  const close = () => setModal(null);

  const q = useQuery({ queryKey: ['material-inspection', projectId, id], queryFn: () => api.get<MaterialDetail>(`/projects/${projectId}/material-inspections/${id}`) });
  const refresh = () => {
    ['material-inspection', 'material-inspections', 'stats', 'attachments', 'document'].forEach((k) => qc.invalidateQueries({ queryKey: [k, projectId] }));
  };
  const onError = (e: unknown) => {
    if (e instanceof ApiError && e.missing?.length) setBlockedErr(e);
    else toast.error(e);
  };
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
    mutationFn: () => api.del(`/projects/${projectId}/material-inspections/${id}`),
    onSuccess: () => {
      toast.success('Đã xoá phiếu');
      refresh();
      navigate('/inspections/materials');
    },
    onError: (e) => {
      setDeleting(false);
      toast.error(e);
    },
  });

  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBox error={q.error} />;
  const d = q.data!;
  const m = d.inspection;
  const voided = !!m.voidedAt;
  const editable = !voided && m.signStatus === 'NOT_CREATED';
  const canCreate = can('INSPECTION_CREATE');
  const canConclude = can('INSPECTION_CONCLUDE');
  const concluded = ['PASSED', 'FAILED', 'PARTIAL'].includes(m.inspectionStatus);
  const allResulted = m.lines.length > 0 && m.lines.every((l) => l.result !== 'NOT_INSPECTED');
  const outdatedRefs = d.references.filter((r) => r.version && r.version.status !== 'APPROVED');

  // Các bước tiếp theo — giúp người dùng biết phiếu đang ở đâu và còn thiếu gì
  const steps = [
    { label: 'Ghi kết quả từng dòng', done: allResulted, hint: allResulted ? '' : `${m.lines.filter((l) => l.result === 'NOT_INSPECTED').length} dòng chưa ghi kết quả` },
    { label: 'Đối chiếu hồ sơ đã duyệt', done: d.references.length > 0 && outdatedRefs.length === 0, hint: d.references.length === 0 ? 'Chưa chọn hồ sơ' : outdatedRefs.length ? 'Có hồ sơ không còn hiệu lực' : '' },
    { label: 'Kết luận phiếu', done: concluded, hint: concluded ? MAT_INSPECTION_STATUS[m.inspectionStatus].label : d.suggestedConclusion ? `Gợi ý: ${MAT_INSPECTION_STATUS[d.suggestedConclusion].label}` : '' },
    { label: 'Lập biên bản', done: m.signStatus !== 'NOT_CREATED', hint: '' },
    { label: 'Ký đủ các bên', done: m.signStatus === 'SIGNED_ALL', hint: d.missingRoles.length && m.signStatus !== 'NOT_CREATED' ? `Thiếu: ${d.missingRoles.map((r) => SIGN_ROLE_LABELS[r] ?? r).join(', ')}` : '' },
    { label: 'Tư vấn xác nhận', done: m.approvalStatus === 'ACCEPTED', hint: d.lotRequiresSupervisor ? 'Dự án yêu cầu để lô được dùng' : 'Không bắt buộc với dự án này' },
  ];

  return (
    <div>
      <Link to="/inspections/materials" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
        <ArrowLeft className="h-4 w-4" /> Danh sách phiếu
      </Link>
      <PageHeader
        title={`Phiếu ${m.code}${m.minutesNo ? ` · Biên bản ${m.minutesNo}` : ''}`}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500">Kiểm tra</span> <StatusBadge map={MAT_INSPECTION_STATUS} value={m.inspectionStatus} />
            <span className="text-xs text-slate-500">Biên bản</span> <StatusBadge map={MINUTES_SIGN_STATUS} value={m.signStatus} />
            <span className="text-xs text-slate-500">Tư vấn</span> <StatusBadge map={SUPERVISOR_STATUS} value={m.approvalStatus} />
          </span>
        }
        actions={
          <>
            <Link to={`/inspections/materials/${m.id}/print`} target="_blank">
              <Button variant="secondary" size="sm" icon={<Printer className="h-4 w-4" />}>In biên bản</Button>
            </Link>
            {canCreate && editable && <Button variant="secondary" size="sm" onClick={() => setModal(<HeaderModal m={m} onClose={close} onDone={refresh} />)}>Sửa thông tin</Button>}
            {!voided && can('VOID_SIGNED') && <Button variant="ghost" size="sm" onClick={() => setVoiding(true)}>Huỷ phiếu</Button>}
            {!voided && m.signStatus === 'NOT_CREATED' && can('DELETE_UNSIGNED', m.createdById) && <Button variant="ghost" size="sm" onClick={() => setDeleting(true)}>Xoá</Button>}
          </>
        }
      />
      {voided && (
        <div className="mb-4 flex items-center gap-2 rounded-md bg-slate-700 px-4 py-2 text-sm font-medium text-white">
          <Ban className="h-4 w-4" /> Phiếu đã huỷ: {m.voidReason}
        </div>
      )}

      {!voided && (
        <div className="card mb-5 p-4">
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Các bước của phiếu</div>
          <ol className="grid gap-2 sm:grid-cols-3 xl:grid-cols-6">
            {steps.map((s, i) => (
              <li key={s.label} className={clsx('flex gap-2 rounded-md border p-2 text-sm', s.done ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200')}>
                {s.done ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-slate-300" />}
                <div>
                  <div className={clsx('font-medium', s.done ? 'text-emerald-800' : 'text-slate-700')}>
                    {i + 1}. {s.label}
                  </div>
                  {s.hint && <div className="text-xs text-slate-500">{s.hint}</div>}
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          <Card
            title={`Dòng vật tư (${m.lines.length})`}
            actions={canCreate && editable && <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setModal(<LineModal inspectionId={m.id} onClose={close} onDone={refresh} />)}>Thêm dòng</Button>}
            bodyClassName="p-0"
          >
            {m.lines.length === 0 && <p className="p-4 text-sm text-slate-500">Chưa có dòng vật tư.</p>}
            <ul className="divide-y divide-slate-200">
              {m.lines.map((l) => (
                <LineRow
                  key={l.id}
                  line={l}
                  editable={editable}
                  voided={voided}
                  onResult={() => setModal(<ResultModal line={l} onClose={close} onDone={refresh} onBlocked={setBlockedErr} />)}
                  onEdit={() => setModal(<LineModal inspectionId={m.id} line={l} onClose={close} onDone={refresh} />)}
                  onDelete={() => {
                    if (window.confirm(`Xoá dòng ${l.materialName}?`)) api.del(`/projects/${projectId}/material-lines/${l.id}`).then(() => { toast.success('Đã xoá dòng'); refresh(); }, onError);
                  }}
                  onPropose={() => setModal(<DispositionModal line={l} onClose={close} onDone={refresh} onBlocked={setBlockedErr} />)}
                  onConfirm={(disp) => setModal(<ConfirmDispositionModal disp={disp} line={l} onClose={close} onDone={refresh} onBlocked={setBlockedErr} />)}
                  onVoidDisp={(disp) => {
                    const reason = window.prompt('Lý do huỷ hướng xử lý?');
                    if (reason) run(`/dispositions/${disp.id}/void`, 'Đã huỷ hướng xử lý', { reason });
                  }}
                />
              ))}
            </ul>
          </Card>

          <Card
            title="Kết luận kiểm tra"
            actions={
              canConclude && editable && (
                <Button size="sm" onClick={() => setModal(<ConcludeModal m={m} suggested={d.suggestedConclusion} onClose={close} onDone={refresh} onBlocked={setBlockedErr} />)}>
                  Kết luận phiếu
                </Button>
              )
            }
          >
            <div className="space-y-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                Trạng thái: <StatusBadge map={MAT_INSPECTION_STATUS} value={m.inspectionStatus} />
                {m.concludedAt && <span className="text-slate-500">kết luận {fmtDateTime(m.concludedAt)}</span>}
              </div>
              {m.conclusionNote && <div className="text-slate-600">Ghi chú: {m.conclusionNote}</div>}
              {d.suggestedConclusion && !concluded && (
                <div className="rounded-md bg-blue-50 px-3 py-2 text-blue-800">
                  Gợi ý theo kết quả các dòng: <b>{MAT_INSPECTION_STATUS[d.suggestedConclusion].label}</b>. Hệ thống không tự kết luận — người kiểm tra xác nhận.
                </div>
              )}
            </div>
          </Card>

          <Card
            title="Hồ sơ đối chiếu (chỉ revision Đã ký duyệt)"
            actions={canCreate && editable && <Button size="sm" icon={<FileSearch className="h-4 w-4" />} onClick={() => setModal(<RefPickerModal inspectionId={m.id} existing={d.references.map((r) => r.documentVersionId)} onClose={close} onDone={refresh} onBlocked={setBlockedErr} />)}>Chọn hồ sơ</Button>}
          >
            {d.references.length === 0 ? (
              <p className="text-sm text-slate-500">Chưa đối chiếu hồ sơ. Chọn hồ sơ vật liệu, catalogue hoặc bản vẽ đã ký duyệt.</p>
            ) : (
              <ul className="space-y-2">
                {d.references.map((r) => (
                  <li key={r.id} className={clsx('rounded-md border p-3 text-sm', r.version?.status !== 'APPROVED' ? 'border-red-300 bg-red-50' : 'border-slate-200')}>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link to={`/documents/${r.version?.document.id}`} className="font-semibold text-brand-700 hover:underline">
                        {r.version?.document.code}
                      </Link>
                      <span className="font-mono text-xs">Rev.{r.version?.revision}</span>
                      <span className="text-slate-600">{r.version?.document.name}</span>
                      <span className="text-xs text-slate-500">{r.version?.document.type.name}</span>
                      {r.version?.status === 'APPROVED' ? <StatusBadge map={APPROVAL_GROUP} value={r.version.approvalGroup} /> : <StatusBadge map={DOC_STATUS} value={r.version?.status} />}
                      {canCreate && editable && (
                        <button className="ml-auto text-slate-400 hover:text-red-600" title="Bỏ tham chiếu" onClick={() => api.del(`/projects/${projectId}/material-inspections/${m.id}/references/${r.id}`).then(refresh, onError)}>
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    {r.version?.status === 'SUPERSEDED' && <div className="mt-1 text-xs font-semibold text-red-700">ĐÃ THAY THẾ — KHÔNG DÙNG CHO THI CÔNG. Chọn revision hiện hành trước khi lập biên bản.</div>}
                    {r.version?.approvalGroup === 'APPROVED_WITH_COMMENTS' && r.version.approvalComments && (
                      <div className="mt-1 flex gap-1.5 text-xs text-amber-800">
                        <MessageSquareWarning className="h-3.5 w-3.5 shrink-0" /> Ý kiến kèm theo (mã B): {r.version.approvalComments}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Ảnh vật tư thực tế và file">
            <AttachmentsPanel entityType="material_inspection" entityId={m.id} kinds={['PHOTO', 'MINUTES', 'OTHER']} canUpload={!voided} />
          </Card>
        </div>

        <div className="space-y-5">
          <Card title="Thông tin phiếu">
            <dl className="space-y-1.5 text-sm">
              <Info label="Ngày nghiệm thu" value={fmtDate(m.inspectionDate)} />
              <Info label="Nhà cung cấp" value={m.supplier?.name} />
              <Info label="Phiếu giao hàng" value={m.deliveryNoteNo} />
              <Info label="Block" value={m.block ? `Block ${m.block.code}` : 'Toàn dự án'} />
              <Info label="Người kiểm tra" value={m.inspector?.fullName} />
              <Info label="Đại diện NCC" value={m.supplierRep} />
              <Info label="Tư vấn giám sát" value={m.supervisorRep} />
              <Info label="Ghi chú" value={m.note} />
            </dl>
          </Card>

          <Card
            title="Biên bản và chữ ký"
            actions={
              !voided &&
              canCreate && (
                <>
                  {m.signStatus === 'NOT_CREATED' && <Button size="sm" loading={action.isPending} onClick={() => run(`/material-inspections/${m.id}/minutes`, 'Đã lập biên bản — nội dung phiếu đã khoá')}>Lập biên bản</Button>}
                  {m.signStatus !== 'NOT_CREATED' && <Button size="sm" onClick={() => setModal(<SignModal m={m} roles={d.requiredRoles} onClose={close} onDone={refresh} />)}>Ghi nhận chữ ký</Button>}
                </>
              )
            }
          >
            <div className="space-y-3 text-sm">
              <div>
                <div className="mb-1 text-xs font-medium text-slate-500">Vai trò ký bắt buộc (cấu hình theo dự án)</div>
                <ul className="space-y-1">
                  {d.requiredRoles.map((r) => (
                    <li key={r} className="flex items-center gap-2">
                      {d.missingRoles.includes(r) ? <Circle className="h-4 w-4 text-slate-300" /> : <CheckCircle2 className="h-4 w-4 text-emerald-600" />}
                      {SIGN_ROLE_LABELS[r] ?? r}
                    </li>
                  ))}
                </ul>
              </div>
              {d.signatures.length > 0 && (
                <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
                  {d.signatures.map((s) => (
                    <li key={s.id} className={clsx('px-3 py-1.5', s.voidedAt && 'text-slate-400 line-through')}>
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{s.signerName}</span>
                        <span className="text-xs text-slate-500">{SIGN_ROLE_LABELS[s.signRole] ?? s.signRole}</span>
                        {!s.voidedAt && !voided && can('VOID_SIGNED') && (
                          <button
                            className="ml-auto text-xs text-slate-400 hover:text-red-600"
                            onClick={() => {
                              const reason = window.prompt('Lý do huỷ chữ ký?');
                              if (reason) run(`/material-inspections/${m.id}/signatures/${s.id}/void`, 'Đã huỷ chữ ký', { reason });
                            }}
                          >
                            Huỷ
                          </button>
                        )}
                      </div>
                      <div className="text-xs text-slate-500">
                        {s.organization} · {fmtDate(s.signedAt)} · {SIGN_METHOD[s.method]}
                        {s.voidedAt && ` · Đã huỷ: ${s.voidReason}`}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {m.signStatus !== 'NOT_CREATED' && !voided && canCreate && d.signatures.every((s) => s.voidedAt) && m.approvalStatus === 'NOT_SUBMITTED' && (
                <button
                  className="text-xs text-slate-500 underline"
                  onClick={() => {
                    const reason = window.prompt('Lý do huỷ lập biên bản (để sửa nội dung phiếu)?');
                    if (reason) run(`/material-inspections/${m.id}/minutes/cancel`, 'Đã huỷ lập biên bản', { reason });
                  }}
                >
                  Huỷ lập biên bản để sửa nội dung phiếu
                </button>
              )}
            </div>
          </Card>

          <Card
            title="Tư vấn giám sát"
            actions={
              !voided && (
                <>
                  {canCreate && ['NOT_SUBMITTED', 'REJECTED'].includes(m.approvalStatus) && (
                    <Button size="sm" variant="secondary" loading={action.isPending} onClick={() => run(`/material-inspections/${m.id}/submit`, 'Đã trình tư vấn', { submittedAt: today() })}>
                      {m.approvalStatus === 'REJECTED' ? 'Trình lại' : 'Trình tư vấn'}
                    </Button>
                  )}
                  {canConclude && m.approvalStatus === 'SUBMITTED' && <Button size="sm" onClick={() => setModal(<SupervisorModal m={m} onClose={close} onDone={refresh} onBlocked={setBlockedErr} />)}>Ghi nhận kết quả</Button>}
                </>
              )
            }
          >
            <div className="space-y-1 text-sm">
              <StatusBadge map={SUPERVISOR_STATUS} value={m.approvalStatus} />
              {m.submittedAt && <div className="text-slate-600">Ngày trình: {fmtDate(m.submittedAt)}</div>}
              {m.supervisorResultAt && <div className="text-slate-600">Kết quả: {fmtDate(m.supervisorResultAt)} · {m.supervisorResultBy}</div>}
              {m.supervisorNote && <div className="text-slate-600">{m.supervisorNote}</div>}
              <p className="text-xs text-slate-500">Kết quả của tư vấn do QA/QC ghi nhận kèm văn bản có xác nhận của tư vấn.</p>
            </div>
          </Card>

          <Card title="Lịch sử xử lý">
            <ol className="relative max-h-[480px] space-y-3 overflow-y-auto border-l border-slate-200 pl-4">
              {d.history.map((h) => (
                <li key={h.id} className="text-sm">
                  <span className="absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full border-2 border-white bg-brand-500" />
                  <div className="font-medium text-slate-800">
                    {h.lineName ? `${h.lineName}: ` : `${FIELD_LABEL[h.field] ?? h.field}: `}
                    {h.fromStatus ? FIELD_MAP[h.field]?.[h.fromStatus]?.label ?? h.fromStatus : 'Tạo'} → {FIELD_MAP[h.field]?.[h.toStatus]?.label ?? h.toStatus}
                  </div>
                  <div className="text-xs text-slate-500">{h.userName} ({ROLE_LABELS[h.role ?? ''] ?? h.role}) · {fmtDateTime(h.createdAt)}</div>
                  {h.note && <div className="text-xs text-slate-600">{h.note}</div>}
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      {modal}
      <Modal open={!!blockedErr} onClose={() => setBlockedErr(null)} title="Chưa thực hiện được" size="sm" footer={<Button onClick={() => setBlockedErr(null)}>Đã hiểu</Button>}>
        <p className="text-sm text-slate-700">{blockedErr?.message}</p>
        <MissingList missing={blockedErr?.missing} />
      </Modal>
      <ConfirmDialog
        open={voiding}
        title="Huỷ phiếu"
        message="Phiếu được giữ lại để truy xuất, không bị xoá."
        danger
        confirmLabel="Huỷ phiếu"
        loading={action.isPending}
        onConfirm={() => {
          run(`/material-inspections/${m.id}/void`, 'Đã huỷ phiếu', { reason: voidReason });
          setVoiding(false);
        }}
        onClose={() => setVoiding(false)}
      >
        <Field label="Lý do huỷ" required className="mt-3">
          <input className="input" value={voidReason} onChange={(e) => setVoidReason(e.target.value)} />
        </Field>
      </ConfirmDialog>
      <ConfirmDialog open={deleting} title="Xoá phiếu chưa ký" message={`Xoá phiếu ${m.code}?`} danger confirmLabel="Xoá" loading={del.isPending} onConfirm={() => del.mutate()} onClose={() => setDeleting(false)} />
    </div>
  );
}

function Info({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="flex gap-3">
      <dt className="w-32 shrink-0 text-slate-500">{label}</dt>
      <dd className="min-w-0 break-words text-slate-800">{value || '—'}</dd>
    </div>
  );
}

function LineRow({
  line: l,
  editable,
  voided,
  onResult,
  onEdit,
  onDelete,
  onPropose,
  onConfirm,
  onVoidDisp,
}: {
  line: MaterialLine;
  editable: boolean;
  voided: boolean;
  onResult: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onPropose: () => void;
  onConfirm: (d: Disposition) => void;
  onVoidDisp: (d: Disposition) => void;
}) {
  const { can } = useProject();
  const [open, setOpen] = useState(l.failedQty > 0);
  const handled = sumActive(l.dispositions);
  const remaining = Math.max(0, l.failedQty - handled);
  const u = l.usability;
  return (
    <li className="p-4">
      <div className="flex flex-wrap items-start gap-3">
        <button className="mt-0.5 text-slate-400" onClick={() => setOpen((o) => !o)} aria-label="Mở rộng">
          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </button>
        <div className="min-w-[200px] flex-1">
          <div className="font-medium text-slate-900">
            {l.materialName} {l.materialCode && <span className="font-mono text-xs text-slate-500">({l.materialCode})</span>}
          </div>
          <div className="text-xs text-slate-500">
            {[l.materialType?.name, l.specification].filter(Boolean).join(' · ') || '—'}
            {l.lotNo && <> · Lô <span className="font-mono">{l.lotNo}</span></>}
          </div>
        </div>
        <div className="text-right text-sm tabular-nums">
          <div>Giao {fmtQty(l.deliveredQty)} {l.unit?.name}</div>
          <div className="text-xs">
            <span className="text-emerald-700">Đạt {fmtQty(l.passedQty)}</span> · <span className="text-red-700">Không đạt {fmtQty(l.failedQty)}</span>
          </div>
        </div>
        <div className="flex flex-col items-end gap-1">
          <StatusBadge map={LINE_RESULT} value={l.result} />
          {u && (
            <span title={u.reasons.join('\n')}>
              <StatusBadge map={LOT_USABILITY} value={u.status} />
            </span>
          )}
        </div>
        <div className="flex gap-1">
          {editable && can('INSPECTION_CONCLUDE') && <Button size="sm" onClick={onResult}>Ghi kết quả</Button>}
          {editable && can('INSPECTION_CREATE') && <Button size="sm" variant="ghost" onClick={onEdit}>Sửa</Button>}
          {editable && can('INSPECTION_CREATE') && <Button size="sm" variant="ghost" onClick={onDelete} aria-label="Xoá dòng"><Trash2 className="h-4 w-4" /></Button>}
        </div>
      </div>
      {open && (
        <div className="ml-7 mt-3 space-y-3">
          {l.resultNote && <div className="text-sm text-slate-600">Ghi chú kết quả: {l.resultNote}</div>}
          {u && u.reasons.length > 0 && u.status !== 'BLOCKED' && <div className="text-xs text-slate-500">Lô chưa được dùng vì: {u.reasons.join('; ')}</div>}
          {l.failedQty > 0 && (
            <div className="rounded-md border border-slate-200">
              <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600">
                <span>
                  Hướng xử lý phần không đạt — đã xử lý {fmtQty(handled)}/{fmtQty(l.failedQty)}
                  {remaining > 0 && <span className="ml-1 text-red-600">(còn {fmtQty(remaining)} chưa có hướng xử lý)</span>}
                </span>
                {!voided && remaining > 0 && can('INSPECTION_CREATE') && <Button size="sm" variant="secondary" icon={<Plus className="h-3.5 w-3.5" />} onClick={onPropose}>Đề xuất xử lý</Button>}
              </div>
              {(l.dispositions ?? []).length === 0 ? (
                <p className="px-3 py-2 text-sm text-slate-500">Chưa có hướng xử lý.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {l.dispositions!.map((disp) => (
                    <li key={disp.id} className={clsx('flex flex-wrap items-center gap-2 px-3 py-2 text-sm', disp.status === 'VOIDED' && 'text-slate-400 line-through')}>
                      <StatusBadge map={DISPOSITION_TYPE} value={disp.type} />
                      <span className="tabular-nums">{fmtQty(disp.quantity)}</span>
                      <span className="text-xs text-slate-600">
                        {disp.type === 'RETURN' && `Trả ${fmtDate(disp.returnDate)} · CT ${disp.returnDocNo}`}
                        {disp.type === 'QUARANTINE' && `${disp.quarantineLocation} · ${disp.reason} · hạn ${fmtDate(disp.deadline)}`}
                        {disp.type === 'CONDITIONAL' && `ĐK: ${disp.conditions} · Phạm vi: ${disp.usageScope}`}
                        {disp.type === 'EXCHANGE' && (disp.replacementInspectionId ? 'Đã gắn phiếu hàng thay thế' : 'Chờ phiếu nghiệm thu hàng thay thế')}
                      </span>
                      <StatusBadge map={DISPOSITION_STATUS} value={disp.status} />
                      {disp.status === 'CONFIRMED' && <span className="text-xs text-slate-500">{disp.confirmedByName} ({ROLE_LABELS[disp.confirmedRole ?? ''] ?? disp.confirmedRole}) · {fmtDate(disp.confirmedAt)}</span>}
                      {disp.status === 'PROPOSED' && <span className="text-xs text-slate-500">Người xác nhận: {DISPOSITION_TYPE[disp.type].confirmer}</span>}
                      <div className="ml-auto flex gap-1">
                        {!voided && disp.status === 'PROPOSED' && can(disp.type === 'CONDITIONAL' ? 'DISPOSITION_CONDITIONAL' : disp.type === 'QUARANTINE' ? 'DISPOSITION_QUARANTINE' : 'DISPOSITION_RETURN_EXCHANGE') && (
                          <Button size="sm" onClick={() => onConfirm(disp)}>Xác nhận</Button>
                        )}
                        {!voided && disp.status !== 'VOIDED' && (disp.status === 'CONFIRMED' ? can('VOID_SIGNED') : can('INSPECTION_CREATE')) && (
                          <Button size="sm" variant="ghost" onClick={() => onVoidDisp(disp)}>Huỷ</Button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <div>
            <div className="mb-1 text-xs font-semibold text-slate-500">CO / CQ của lô</div>
            <AttachmentsPanel entityType="material_line" entityId={l.id} kinds={['CO', 'CQ', 'OTHER']} canUpload={!voided && can('INSPECTION_CREATE')} />
          </div>
        </div>
      )}
    </li>
  );
}

// ───── Modal ─────

function useProjectPost() {
  const { projectId } = useProject();
  return (url: string, body?: unknown) => api.post(`/projects/${projectId}${url}`, body);
}

function HeaderModal({ m, onClose, onDone }: { m: MaterialInspection; onClose: () => void; onDone: () => void }) {
  const { projectId } = useProject();
  const toast = useToast();
  const [f, setF] = useState({
    inspectionDate: m.inspectionDate.slice(0, 10),
    deliveryNoteNo: m.deliveryNoteNo ?? '',
    minutesNo: m.minutesNo ?? '',
    supplierRep: m.supplierRep ?? '',
    supervisorRep: m.supervisorRep ?? '',
    note: m.note ?? '',
  });
  const save = useMutation({
    mutationFn: () => api.put(`/projects/${projectId}/material-inspections/${m.id}`, f),
    onSuccess: () => {
      toast.success('Đã lưu');
      onDone();
      onClose();
    },
    onError: toast.error,
  });
  return (
    <Modal open onClose={onClose} title={`Sửa thông tin phiếu ${m.code}`} footer={<><Button variant="secondary" onClick={onClose}>Huỷ bỏ</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Lưu</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Ngày nghiệm thu"><input type="date" className="input" value={f.inspectionDate} onChange={(e) => setF({ ...f, inspectionDate: e.target.value })} /></Field>
        <Field label="Số biên bản"><input className="input" value={f.minutesNo} onChange={(e) => setF({ ...f, minutesNo: e.target.value })} /></Field>
        <Field label="Phiếu giao hàng"><input className="input" value={f.deliveryNoteNo} onChange={(e) => setF({ ...f, deliveryNoteNo: e.target.value })} /></Field>
        <Field label="Đại diện nhà cung cấp"><input className="input" value={f.supplierRep} onChange={(e) => setF({ ...f, supplierRep: e.target.value })} /></Field>
        <Field label="Tư vấn giám sát"><input className="input" value={f.supervisorRep} onChange={(e) => setF({ ...f, supervisorRep: e.target.value })} /></Field>
        <Field label="Ghi chú"><input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function LineModal({ inspectionId, line, onClose, onDone }: { inspectionId: string; line?: MaterialLine; onClose: () => void; onDone: () => void }) {
  const { projectId } = useProject();
  const toast = useToast();
  const matQ = useQuery({ queryKey: ['categories', 'MATERIAL_TYPE'], queryFn: () => api.get<{ items: { id: string; name: string }[] }>('/categories', { type: 'MATERIAL_TYPE', active: true }) });
  const unitQ = useQuery({ queryKey: ['categories', 'UNIT'], queryFn: () => api.get<{ items: { id: string; name: string }[] }>('/categories', { type: 'UNIT', active: true }) });
  const [f, setF] = useState({
    materialTypeId: line?.materialTypeId ?? '',
    materialName: line?.materialName ?? '',
    materialCode: line?.materialCode ?? '',
    specification: line?.specification ?? '',
    unitId: line?.unitId ?? '',
    deliveredQty: line ? String(line.deliveredQty) : '',
    lotNo: line?.lotNo ?? '',
  });
  const save = useMutation({
    mutationFn: () => {
      const body = { ...f, deliveredQty: Number(f.deliveredQty) };
      return line ? api.put(`/projects/${projectId}/material-lines/${line.id}`, body) : api.post(`/projects/${projectId}/material-inspections/${inspectionId}/lines`, body);
    },
    onSuccess: () => {
      toast.success('Đã lưu dòng vật tư');
      onDone();
      onClose();
    },
    onError: toast.error,
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open onClose={onClose} title={line ? `Sửa dòng ${line.materialName}` : 'Thêm dòng vật tư'} footer={<><Button variant="secondary" onClick={onClose}>Huỷ bỏ</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Lưu</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Loại vật tư">
          <select className="input" value={f.materialTypeId} onChange={set('materialTypeId')}>
            <option value="">—</option>
            {matQ.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Tên vật tư" required><input className="input" value={f.materialName} onChange={set('materialName')} /></Field>
        <Field label="Mã vật tư"><input className="input" value={f.materialCode} onChange={set('materialCode')} /></Field>
        <Field label="Quy cách"><input className="input" value={f.specification} onChange={set('specification')} placeholder="Kích thước, màu sắc, chủng loại" /></Field>
        <Field label="Đơn vị tính">
          <select className="input" value={f.unitId} onChange={set('unitId')}>
            <option value="">—</option>
            {unitQ.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Số lượng giao" required hint={line && line.result !== 'NOT_INSPECTED' ? 'Đổi số lượng sẽ đưa kết quả dòng về Chưa kiểm tra' : undefined}>
          <input type="number" min={0} step="any" className="input" value={f.deliveredQty} onChange={set('deliveredQty')} />
        </Field>
        <Field label="Mã lô sản xuất"><input className="input font-mono" value={f.lotNo} onChange={set('lotNo')} /></Field>
      </div>
    </Modal>
  );
}

function ResultModal({ line, onClose, onDone, onBlocked }: { line: MaterialLine; onClose: () => void; onDone: () => void; onBlocked: (e: ApiError) => void }) {
  const post = useProjectPost();
  const toast = useToast();
  const [f, setF] = useState({
    result: line.result === 'NOT_INSPECTED' ? 'PASSED' : line.result,
    passedQty: String(line.result === 'NOT_INSPECTED' ? line.deliveredQty : line.passedQty),
    failedQty: String(line.result === 'NOT_INSPECTED' ? 0 : line.failedQty),
    resultNote: line.resultNote ?? '',
    confirm: false,
  });
  const m = useMutation({
    mutationFn: () => post(`/material-lines/${line.id}/result`, { ...f, passedQty: Number(f.passedQty), failedQty: Number(f.failedQty) }),
    onSuccess: () => {
      toast.success('Đã ghi kết quả');
      onDone();
      onClose();
    },
    onError: (e) => (e instanceof ApiError && e.missing ? onBlocked(e) : toast.error(e)),
  });
  const pick = (result: string) => {
    if (result === 'PASSED') setF({ ...f, result, passedQty: String(line.deliveredQty), failedQty: '0' });
    else setF({ ...f, result });
  };
  return (
    <Modal open onClose={onClose} title={`Ghi kết quả — ${line.materialName}`} footer={<><Button variant="secondary" onClick={onClose}>Huỷ bỏ</Button><Button loading={m.isPending} disabled={!f.confirm} onClick={() => m.mutate()}>Ghi kết quả</Button></>}>
      <div className="space-y-3 text-sm">
        <p className="text-slate-600">Số lượng giao: <b>{fmtQty(line.deliveredQty)} {line.unit?.name}</b>. Tổng đạt + không đạt không vượt số lượng giao.</p>
        <div className="flex flex-wrap gap-2">
          {Object.entries(LINE_RESULT).filter(([k]) => k !== 'NOT_INSPECTED').map(([k, v]) => (
            <button key={k} className={clsx('rounded-md border px-3 py-1.5 text-sm', f.result === k ? 'border-brand-500 bg-brand-50 font-medium text-brand-700' : 'border-slate-300')} onClick={() => pick(k)}>
              {v.label}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Số lượng đạt"><input type="number" min={0} step="any" className="input" value={f.passedQty} onChange={(e) => setF({ ...f, passedQty: e.target.value })} /></Field>
          <Field label="Số lượng không đạt"><input type="number" min={0} step="any" className="input" value={f.failedQty} onChange={(e) => setF({ ...f, failedQty: e.target.value })} /></Field>
        </div>
        <Field label="Ghi chú" hint="Bắt buộc với Chờ bổ sung hồ sơ / Chờ xử lý"><textarea className="input" value={f.resultNote} onChange={(e) => setF({ ...f, resultNote: e.target.value })} /></Field>
        <label className="flex items-start gap-2 rounded-md bg-amber-50 p-2 text-amber-900">
          <input type="checkbox" className="mt-0.5" checked={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.checked })} />
          Tôi là người kiểm tra và xác nhận kết quả trên theo kiểm tra thực tế và hồ sơ được duyệt.
        </label>
      </div>
    </Modal>
  );
}

function ConcludeModal({ m, suggested, onClose, onDone, onBlocked }: { m: MaterialInspection; suggested: string | null; onClose: () => void; onDone: () => void; onBlocked: (e: ApiError) => void }) {
  const post = useProjectPost();
  const toast = useToast();
  const [status, setStatus] = useState(suggested ?? 'PASSED');
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState(false);
  const mu = useMutation({
    mutationFn: () => post(`/material-inspections/${m.id}/conclude`, { status, note, confirm }),
    onSuccess: () => {
      toast.success('Đã kết luận phiếu');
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
    <Modal open onClose={onClose} title={`Kết luận phiếu ${m.code}`} footer={<><Button variant="secondary" onClick={onClose}>Huỷ bỏ</Button><Button loading={mu.isPending} disabled={!confirm} onClick={() => mu.mutate()}>Kết luận</Button></>}>
      <div className="space-y-3 text-sm">
        {suggested && <p className="rounded-md bg-blue-50 px-3 py-2 text-blue-800">Gợi ý theo kết quả các dòng: <b>{MAT_INSPECTION_STATUS[suggested].label}</b></p>}
        <Field label="Kết luận">
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
            {['PASSED', 'PARTIAL', 'FAILED', 'AWAITING_DOCS', 'PENDING_ACTION'].map((k) => <option key={k} value={k}>{MAT_INSPECTION_STATUS[k].label}</option>)}
          </select>
        </Field>
        <Field label="Ghi chú"><textarea className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <label className="flex items-start gap-2 rounded-md bg-amber-50 p-2 text-amber-900">
          <input type="checkbox" className="mt-0.5" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
          Tôi là người kiểm tra và xác nhận kết luận này.
        </label>
      </div>
    </Modal>
  );
}

function DispositionModal({ line, onClose, onDone, onBlocked }: { line: MaterialLine; onClose: () => void; onDone: () => void; onBlocked: (e: ApiError) => void }) {
  const post = useProjectPost();
  const toast = useToast();
  const remaining = Math.max(0, line.failedQty - sumActive(line.dispositions));
  const [f, setF] = useState({ type: 'RETURN', quantity: String(remaining), returnDate: today(), returnDocNo: '', quarantineLocation: '', reason: '', deadline: '', conditions: '', usageScope: '', note: '' });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const mu = useMutation({
    mutationFn: () => post(`/material-lines/${line.id}/dispositions`, { ...f, quantity: Number(f.quantity) }),
    onSuccess: () => {
      toast.success('Đã đề xuất hướng xử lý — chờ người có thẩm quyền xác nhận');
      onDone();
      onClose();
    },
    onError: (e) => (e instanceof ApiError && e.missing ? onBlocked(e) : toast.error(e)),
  });
  return (
    <Modal open onClose={onClose} title={`Đề xuất xử lý — ${line.materialName}`} footer={<><Button variant="secondary" onClick={onClose}>Huỷ bỏ</Button><Button loading={mu.isPending} onClick={() => mu.mutate()}>Đề xuất</Button></>}>
      <div className="space-y-3 text-sm">
        <p className="text-slate-600">Phần không đạt còn chưa có hướng xử lý: <b>{fmtQty(remaining)} {line.unit?.name}</b></p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Hướng xử lý" required>
            <select className="input" value={f.type} onChange={set('type')}>
              {Object.entries(DISPOSITION_TYPE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </Field>
          <Field label="Số lượng" required><input type="number" min={0} step="any" className="input" value={f.quantity} onChange={set('quantity')} /></Field>
        </div>
        <p className="text-xs text-slate-500">Người xác nhận: {DISPOSITION_TYPE[f.type].confirmer}</p>
        {f.type === 'RETURN' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Ngày trả" required><input type="date" className="input" value={f.returnDate} onChange={set('returnDate')} /></Field>
            <Field label="Chứng từ trả" required><input className="input" value={f.returnDocNo} onChange={set('returnDocNo')} /></Field>
          </div>
        )}
        {f.type === 'EXCHANGE' && <p className="text-xs text-slate-600">Hàng thay thế phải qua phiếu nghiệm thu mới; gắn phiếu khi xác nhận hoặc sau đó.</p>}
        {f.type === 'QUARANTINE' && (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Vị trí cách ly" required><input className="input" value={f.quarantineLocation} onChange={set('quarantineLocation')} /></Field>
            <Field label="Lý do" required><input className="input" value={f.reason} onChange={set('reason')} /></Field>
            <Field label="Hạn xử lý" required><input type="date" className="input" value={f.deadline} onChange={set('deadline')} /></Field>
          </div>
        )}
        {f.type === 'CONDITIONAL' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Điều kiện chấp nhận" required><textarea className="input" value={f.conditions} onChange={set('conditions')} /></Field>
            <Field label="Phạm vi sử dụng" required><textarea className="input" value={f.usageScope} onChange={set('usageScope')} /></Field>
          </div>
        )}
        <Field label="Ghi chú"><input className="input" value={f.note} onChange={set('note')} /></Field>
      </div>
    </Modal>
  );
}

function ConfirmDispositionModal({ disp, line, onClose, onDone, onBlocked }: { disp: Disposition; line: MaterialLine; onClose: () => void; onDone: () => void; onBlocked: (e: ApiError) => void }) {
  const { projectId } = useProject();
  const toast = useToast();
  const [files, setFiles] = useState<File[]>([]);
  const [note, setNote] = useState('');
  const mu = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append('payload', JSON.stringify({ note }));
      files.forEach((f) => fd.append('files', f));
      return api.upload(`/projects/${projectId}/dispositions/${disp.id}/confirm`, fd);
    },
    onSuccess: () => {
      toast.success('Đã xác nhận hướng xử lý');
      onDone();
      onClose();
    },
    onError: (e) => (e instanceof ApiError && e.missing ? onBlocked(e) : toast.error(e)),
  });
  return (
    <Modal open onClose={onClose} title={`Xác nhận ${DISPOSITION_TYPE[disp.type].label} — ${line.materialName}`} footer={<><Button variant="secondary" onClick={onClose}>Huỷ bỏ</Button><Button loading={mu.isPending} onClick={() => mu.mutate()}>Xác nhận</Button></>}>
      <div className="space-y-3 text-sm">
        <p>Số lượng: <b>{fmtQty(disp.quantity)} {line.unit?.name}</b></p>
        <Field label={disp.type === 'CONDITIONAL' ? 'Văn bản chấp thuận của tư vấn giám sát' : 'Chứng từ kèm theo (nếu có)'} required={disp.type === 'CONDITIONAL'}>
          <input type="file" multiple accept=".pdf,image/*,.doc,.docx" className="input py-1.5" onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
        </Field>
        <Field label="Ghi chú"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function RefPickerModal({ inspectionId, existing, onClose, onDone, onBlocked }: { inspectionId: string; existing: string[]; onClose: () => void; onDone: () => void; onBlocked: (e: ApiError) => void }) {
  const { projectId } = useProject();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const listQ = useQuery({
    queryKey: ['approved-versions', projectId, search],
    queryFn: () =>
      api.get<{ items: { id: string; revision: string; approvalGroup: string; approvalComments?: string | null; document: { code: string; name: string; type: { name: string } } }[] }>(
        `/projects/${projectId}/approved-versions`,
        { typeCodes: 'MAT,CAT,SD,MSUB,SAMPLE', search },
      ),
  });
  const add = useMutation({
    mutationFn: (documentVersionId: string) => api.post(`/projects/${projectId}/material-inspections/${inspectionId}/references`, { documentVersionId }),
    onSuccess: () => {
      toast.success('Đã thêm hồ sơ đối chiếu');
      onDone();
    },
    onError: (e) => (e instanceof ApiError && e.missing ? onBlocked(e) : toast.error(e)),
  });
  const items = (listQ.data?.items ?? []).filter((v) => !existing.includes(v.id));
  return (
    <Modal open onClose={onClose} title="Chọn hồ sơ đối chiếu" size="lg" footer={<Button onClick={onClose}>Xong</Button>}>
      <p className="mb-3 text-sm text-slate-600">Chỉ hiện hồ sơ vật liệu, catalogue, bản vẽ, hồ sơ trình duyệt vật liệu, phê duyệt mẫu ở trạng thái <b>Đã ký duyệt (A hoặc B)</b>. Revision được ghim cố định vào phiếu.</p>
      <input className="input mb-3" placeholder="Tìm mã, tên hồ sơ" value={search} onChange={(e) => setSearch(e.target.value)} />
      {listQ.isLoading && <Spinner />}
      {listQ.data && items.length === 0 && <p className="text-sm text-slate-500">Không có hồ sơ đã ký duyệt phù hợp. Vào mục Hồ sơ để đưa hồ sơ tới trạng thái Đã ký duyệt.</p>}
      <ul className="divide-y divide-slate-100">
        {items.map((v) => (
          <li key={v.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
            <span className="font-semibold">{v.document.code}</span>
            <span className="font-mono text-xs">Rev.{v.revision}</span>
            <span className="text-slate-600">{v.document.name}</span>
            <Badge tone="gray">{v.document.type.name}</Badge>
            <StatusBadge map={APPROVAL_GROUP} value={v.approvalGroup} />
            <Button size="sm" className="ml-auto" loading={add.isPending && add.variables === v.id} onClick={() => add.mutate(v.id)}>Chọn</Button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function SignModal({ m, roles, onClose, onDone }: { m: MaterialInspection; roles: string[]; onClose: () => void; onDone: () => void }) {
  const { projectId } = useProject();
  const toast = useToast();
  const [f, setF] = useState({ signerName: '', organization: '', signRole: roles[0] ?? 'PREPARED', signedAt: today(), method: 'WET_SCAN' });
  const [file, setFile] = useState<File | null>(null);
  const mu = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append('payload', JSON.stringify(f));
      if (file) fd.append('file', file);
      return api.upload<{ signStatus: string }>(`/projects/${projectId}/material-inspections/${m.id}/signatures`, fd);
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
    <Modal open onClose={onClose} title={`Ghi nhận chữ ký — biên bản ${m.minutesNo}`} footer={<><Button variant="secondary" onClick={onClose}>Huỷ bỏ</Button><Button loading={mu.isPending} onClick={() => mu.mutate()}>Lưu</Button></>}>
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
        <Field label="Bản scan biên bản đã ký"><input type="file" accept=".pdf,image/*" className="input py-1.5" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
      </div>
    </Modal>
  );
}

function SupervisorModal({ m, onClose, onDone, onBlocked }: { m: MaterialInspection; onClose: () => void; onDone: () => void; onBlocked: (e: ApiError) => void }) {
  const { projectId } = useProject();
  const toast = useToast();
  const [f, setF] = useState({ result: 'ACCEPTED', resultAt: today(), resultBy: m.supervisorRep ?? '', note: '' });
  const [files, setFiles] = useState<File[]>([]);
  const mu = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append('payload', JSON.stringify(f));
      files.forEach((x) => fd.append('files', x));
      return api.upload(`/projects/${projectId}/material-inspections/${m.id}/supervisor-result`, fd);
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
    <Modal open onClose={onClose} title="Ghi nhận kết quả tư vấn giám sát" footer={<><Button variant="secondary" onClick={onClose}>Huỷ bỏ</Button><Button loading={mu.isPending} onClick={() => mu.mutate()}>Lưu</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Kết quả" required>
          <select className="input" value={f.result} onChange={(e) => setF({ ...f, result: e.target.value })}>
            <option value="ACCEPTED">Tư vấn xác nhận đạt</option>
            <option value="REJECTED">Tư vấn không chấp nhận</option>
          </select>
        </Field>
        <Field label="Ngày"><input type="date" className="input" value={f.resultAt} onChange={(e) => setF({ ...f, resultAt: e.target.value })} /></Field>
        <Field label="Người xác nhận của tư vấn" required><input className="input" value={f.resultBy} onChange={(e) => setF({ ...f, resultBy: e.target.value })} /></Field>
        <Field label="Văn bản / biên bản có xác nhận của tư vấn" required><input type="file" multiple accept=".pdf,image/*" className="input py-1.5" onChange={(e) => setFiles(Array.from(e.target.files ?? []))} /></Field>
        <Field label="Nội dung" hint="Bắt buộc khi không chấp nhận" className="sm:col-span-2"><textarea className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}
