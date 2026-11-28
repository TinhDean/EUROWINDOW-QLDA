import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import clsx from 'clsx';
import { AlertTriangle, ArrowLeft, Ban, GitCompare, MessageSquareWarning, Plus } from 'lucide-react';
import { api } from '../../lib/api';
import { useProject } from '../../lib/project';
import { useToast } from '../../components/Toast';
import { Badge, Button, Card, ConfirmDialog, ErrorBox, Field, Modal, PageHeader, Spinner, StatusBadge } from '../../components/ui';
import { AttachmentsPanel } from '../../components/Attachments';
import { ACTION_LABELS, APPROVAL_GROUP, DOC_STATUS, ROLE_LABELS, SIGN_METHOD, SIGN_ROLE_LABELS, fmtDate, fmtDateTime } from '../../lib/labels';
import type { ApprovalCode, DocReference, DocumentItem, DocumentVersion, Signature, ActivityLog } from '../../lib/types';
import { ACTION_META, TransitionModal, type DocAction } from './TransitionModal';
import { DocumentFormModal } from './DocumentForm';

interface DetailResp {
  document: DocumentItem & { versions: DocumentVersion[] };
  signatures: Signature[];
  references: DocReference[];
  canCreateRevision: string | null;
  nextRevision: string;
}

/** Thao tác hiển thị theo trạng thái (backend vẫn kiểm tra lại toàn bộ). */
const ACTIONS_BY_STATUS: Record<string, { action: DocAction; perm: string }[]> = {
  UNSIGNED: [{ action: 'SIGN', perm: 'DOCUMENT_SIGN' }, { action: 'VOID', perm: 'VOID_SIGNED' }],
  SIGNED: [{ action: 'SUBMIT', perm: 'DOCUMENT_EDIT' }, { action: 'VOID', perm: 'VOID_SIGNED' }, { action: 'CORRECT', perm: 'STATUS_CORRECTION' }],
  SUBMITTED: [
    { action: 'APPROVE', perm: 'DOCUMENT_EDIT' },
    { action: 'REJECT', perm: 'DOCUMENT_EDIT' },
    { action: 'VOID', perm: 'VOID_SIGNED' },
    { action: 'CORRECT', perm: 'STATUS_CORRECTION' },
  ],
  APPROVED: [{ action: 'VOID', perm: 'VOID_SIGNED' }, { action: 'CORRECT', perm: 'STATUS_CORRECTION' }],
  REJECTED: [{ action: 'VOID', perm: 'VOID_SIGNED' }, { action: 'CORRECT', perm: 'STATUS_CORRECTION' }],
};

export function DocumentDetailPage() {
  const { id } = useParams();
  const { projectId, can } = useProject();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [doing, setDoing] = useState<{ version: DocumentVersion; action: DocAction } | null>(null);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [newRev, setNewRev] = useState<string | null>(null);
  const [comparing, setComparing] = useState(false);
  const [signing, setSigning] = useState<DocumentVersion | null>(null);

  const q = useQuery({ queryKey: ['document', projectId, id], queryFn: () => api.get<DetailResp>(`/projects/${projectId}/documents/${id}`) });
  const codesQ = useQuery({ queryKey: ['approval-codes', projectId], queryFn: () => api.get<{ items: ApprovalCode[] }>(`/projects/${projectId}/approval-codes`) });
  const histQ = useQuery({
    queryKey: ['document-history', projectId, id],
    queryFn: () => api.get<{ history: { id: string; revision?: string; fromStatus?: string; toStatus: string; userName?: string; role?: string; note?: string; isCorrection: boolean; createdAt: string }[]; activity: ActivityLog[] }>(`/projects/${projectId}/documents/${id}/history`),
  });

  const refresh = () => {
    ['document', 'document-history', 'documents', 'stats', 'attachments'].forEach((k) => qc.invalidateQueries({ queryKey: [k, projectId] }));
    qc.invalidateQueries({ queryKey: ['notifications'] });
  };

  const revM = useMutation({
    mutationFn: (revision: string) => api.post(`/projects/${projectId}/documents/${id}/revisions`, { revision }),
    onSuccess: () => {
      toast.success('Đã lập revision mới');
      setNewRev(null);
      refresh();
    },
    onError: toast.error,
  });
  const delM = useMutation({
    mutationFn: () => api.del(`/projects/${projectId}/documents/${id}`),
    onSuccess: () => {
      toast.success('Đã xoá hồ sơ');
      refresh();
      navigate('/documents');
    },
    onError: (e) => {
      toast.error(e);
      setDeleting(false);
    },
  });

  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBox error={q.error} />;
  const { document: d, signatures, references, canCreateRevision, nextRevision } = q.data!;
  const current = d.versions.find((v) => v.id === d.currentVersionId);
  const neverSigned = d.versions.every((v) => v.status === 'UNSIGNED') && signatures.length === 0;

  return (
    <div>
      <Link to="/documents" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
        <ArrowLeft className="h-4 w-4" /> Danh sách hồ sơ
      </Link>
      <PageHeader
        title={`${d.code} — ${d.name}`}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            {d.type.name}
            {d.workItem && <> · {d.workItem.name}</>}
            {' · '}
            {d.blocks?.length ? `Block ${d.blocks.map((b) => b.code).join(', ')}` : 'Toàn dự án'}
            {d.overdue && (
              <Badge tone="red">
                <AlertTriangle className="h-3 w-3" /> {d.overdue === 'SIGN' ? 'Chờ ký quá hạn' : 'Chờ duyệt quá hạn'}
              </Badge>
            )}
          </span>
        }
        actions={
          <>
            {d.versions.length > 1 && <Button variant="secondary" size="sm" icon={<GitCompare className="h-4 w-4" />} onClick={() => setComparing(true)}>So sánh revision</Button>}
            {can('DOCUMENT_EDIT') && !canCreateRevision && (
              <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setNewRev(nextRevision)}>Lập revision mới</Button>
            )}
            {can('DOCUMENT_EDIT') && <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>Sửa thông tin</Button>}
            {neverSigned && can('DELETE_UNSIGNED', d.createdById) && <Button variant="ghost" size="sm" onClick={() => setDeleting(true)}>Xoá</Button>}
          </>
        }
      />

      <div className="mb-5 grid gap-3 md:grid-cols-3">
        <div className={clsx('card p-4 md:col-span-2', current ? 'border-emerald-300' : 'border-amber-300')}>
          <div className="text-xs font-medium text-slate-500">Revision hiệu lực cho thi công và nghiệm thu</div>
          {current ? (
            <div className="mt-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-lg font-semibold">Rev.{current.revision}</span>
                <StatusBadge map={APPROVAL_GROUP} value={current.approvalGroup} />
                <span className="text-sm text-slate-500">duyệt {fmtDate(current.approvedAt)} bởi {current.approverName}</span>
              </div>
              {current.approvalGroup === 'APPROVED_WITH_COMMENTS' && current.approvalComments && (
                <div className="mt-2 flex gap-2 rounded-md bg-amber-50 p-2 text-sm text-amber-900">
                  <MessageSquareWarning className="mt-0.5 h-4 w-4 shrink-0" />
                  <span><b>Ý kiến kèm theo:</b> {current.approvalComments}</span>
                </div>
              )}
            </div>
          ) : (
            <div className="mt-1 text-sm text-amber-800">Chưa có revision Đã ký duyệt — phiếu nghiệm thu chưa tham chiếu được hồ sơ này.</div>
          )}
        </div>
        <div className="card p-4 text-sm">
          <div className="text-xs font-medium text-slate-500">Phạm vi áp dụng</div>
          <div className="mt-1 space-y-1">
            <div>Phụ trách: {d.owner?.fullName ?? '—'}</div>
            <div>Mã sản phẩm: {d.scopes.filter((s) => s.productType).map((s) => s.productType!.code).join(', ') || '—'}</div>
            {d.scopes.filter((s) => s.materialType || s.materialCode || s.supplier).map((s, i) => (
              <div key={i}>Vật tư: {[s.materialType?.name, s.materialCode, s.supplier?.name].filter(Boolean).join(' · ')}</div>
            ))}
            {d.note && <div className="text-slate-600">{d.note}</div>}
          </div>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          {d.versions.map((v) => (
            <VersionCard
              key={v.id}
              v={v}
              isCurrent={v.id === d.currentVersionId}
              signatures={signatures.filter((s) => s.entityId === v.id)}
              references={references.filter((r) => r.documentVersionId === v.id)}
              supersededBy={d.versions.find((x) => x.id === v.supersededById)?.revision}
              actions={(ACTIONS_BY_STATUS[v.status] ?? []).filter((a) => can(a.perm))}
              canAddSignature={can('DOCUMENT_SIGN') && !['UNSIGNED', 'VOIDED', 'SUPERSEDED'].includes(v.status)}
              onAction={(action) => setDoing({ version: v, action })}
              onAddSignature={() => setSigning(v)}
            />
          ))}
        </div>
        <div className="space-y-5">
          <Card title="Lịch sử phê duyệt">
            {histQ.isLoading && <Spinner />}
            <ol className="relative space-y-4 border-l border-slate-200 pl-4">
              {histQ.data?.history.map((h) => (
                <li key={h.id} className="text-sm">
                  <span className={clsx('absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full border-2 border-white', h.isCorrection ? 'bg-amber-500' : 'bg-brand-500')} />
                  <div className="font-medium text-slate-800">
                    Rev.{h.revision}: {h.fromStatus ? DOC_STATUS[h.fromStatus]?.label : 'Tạo'} → {DOC_STATUS[h.toStatus]?.label}
                    {h.isCorrection && <Badge tone="amber" className="ml-1">Sửa nhầm</Badge>}
                  </div>
                  <div className="text-xs text-slate-500">{h.userName} ({ROLE_LABELS[h.role ?? ''] ?? (h.role === 'SYSTEM' ? 'Tự động' : h.role)}) · {fmtDateTime(h.createdAt)}</div>
                  {h.note && <div className="mt-0.5 text-xs text-slate-600">{h.note}</div>}
                </li>
              ))}
            </ol>
          </Card>
          <Card title="Lịch sử thay đổi">
            <ul className="max-h-80 space-y-2 overflow-y-auto text-xs">
              {histQ.data?.activity.map((a) => (
                <li key={a.id}>
                  <span className="font-medium text-slate-700">{ACTION_LABELS[a.action] ?? a.action}</span> · {a.summary}
                  <div className="text-slate-500">{a.userName} · {fmtDateTime(a.createdAt)}</div>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>

      {doing && (
        <TransitionModal version={doing.version} documentCode={d.code} action={doing.action} codes={codesQ.data?.items ?? []} onClose={() => setDoing(null)} onDone={refresh} />
      )}
      {editing && <DocumentFormModal doc={d} onClose={() => setEditing(false)} />}
      {signing && <SignatureModal version={signing} onClose={() => setSigning(null)} onDone={refresh} />}
      {comparing && <CompareModal versions={d.versions} onClose={() => setComparing(false)} />}
      <Modal
        open={newRev !== null}
        onClose={() => setNewRev(null)}
        title="Lập revision mới"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setNewRev(null)}>Huỷ bỏ</Button>
            <Button loading={revM.isPending} onClick={() => newRev && revM.mutate(newRev)}>Tạo revision</Button>
          </>
        }
      >
        <div className="space-y-3 text-sm">
          <p className="text-slate-600">
            Revision mới bắt đầu ở trạng thái Chưa ký. {d.versions[0]?.status === 'APPROVED' ? 'Revision mã B hiện tại vẫn dùng được cho đến khi bản mới được ký duyệt.' : 'Revision bị trả về được giữ nguyên để tra cứu.'}
          </p>
          <Field label="Số revision" required>
            <input className="input font-mono" value={newRev ?? ''} onChange={(e) => setNewRev(e.target.value)} />
          </Field>
        </div>
      </Modal>
      <ConfirmDialog
        open={deleting}
        title="Xoá hồ sơ chưa ký"
        message={`Xoá hồ sơ ${d.code}? Chỉ thực hiện được khi chưa có chữ ký nào; thao tác được ghi vào nhật ký.`}
        danger
        confirmLabel="Xoá"
        loading={delM.isPending}
        onConfirm={() => delM.mutate()}
        onClose={() => setDeleting(false)}
      />
    </div>
  );
}

function VersionCard({
  v,
  isCurrent,
  signatures,
  references,
  supersededBy,
  actions,
  canAddSignature,
  onAction,
  onAddSignature,
}: {
  v: DocumentVersion;
  isCurrent: boolean;
  signatures: Signature[];
  references: DocReference[];
  supersededBy?: string;
  actions: { action: DocAction }[];
  canAddSignature: boolean;
  onAction: (a: DocAction) => void;
  onAddSignature: () => void;
}) {
  const [showFiles, setShowFiles] = useState(isCurrent || ['UNSIGNED', 'SIGNED', 'SUBMITTED'].includes(v.status));
  const dead = v.status === 'SUPERSEDED' || v.status === 'VOIDED';
  return (
    <section className={clsx('card overflow-hidden', isCurrent && 'ring-2 ring-emerald-400', dead && 'bg-slate-50')}>
      {v.status === 'SUPERSEDED' && (
        <div className="flex items-center gap-2 bg-slate-700 px-4 py-2 text-sm font-semibold text-white">
          <Ban className="h-4 w-4" /> ĐÃ THAY THẾ — KHÔNG DÙNG CHO THI CÔNG
          <span className="font-normal text-slate-300">(bởi Rev.{supersededBy} · {fmtDate(v.supersededAt)})</span>
        </div>
      )}
      {v.status === 'VOIDED' && (
        <div className="flex items-center gap-2 bg-slate-200 px-4 py-2 text-sm font-medium text-slate-700">
          <Ban className="h-4 w-4" /> Đã huỷ: {v.voidReason} (trước đó: {DOC_STATUS[v.statusBeforeVoid ?? '']?.label})
        </div>
      )}
      <header className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-3">
        <span className="font-mono text-base font-semibold">Rev.{v.revision}</span>
        <StatusBadge map={DOC_STATUS} value={v.status} />
        {v.approvalGroup && v.status !== 'REJECTED' && <StatusBadge map={APPROVAL_GROUP} value={v.approvalGroup} />}
        {v.approvalCode && <span className="text-xs text-slate-500">mã {v.approvalCode.code}</span>}
        {isCurrent && <Badge tone="green">Đang hiệu lực</Badge>}
        <span className="text-xs text-slate-500">từ {fmtDateTime(v.statusAt)}</span>
        <div className="ml-auto flex flex-wrap gap-1.5">
          {actions.map(({ action }) => (
            <Button key={action} size="sm" variant={ACTION_META[action].danger ? 'ghost' : action === 'REJECT' ? 'secondary' : 'primary'} onClick={() => onAction(action)}>
              {ACTION_META[action].label}
            </Button>
          ))}
        </div>
      </header>
      <div className="space-y-4 p-4">
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <Info label="Người chịu trách nhiệm" value={v.responsibleName} />
          <Info label="Ghi chú tình trạng" value={v.statusNote} />
          <Info label="Ngày tạo" value={fmtDate(v.createdAt)} />
          {v.signedAt && <Info label="Đã ký" value={`${v.signerName} (${SIGN_ROLE_LABELS[v.signerRole ?? ''] ?? v.signerRole}) · ${fmtDate(v.signedAt)}`} />}
          {v.submittedAt && <Info label="Trình duyệt" value={`${fmtDate(v.submittedAt)} → ${v.submittedTo}`} />}
          {v.submittedAt && <Info label="Người trình / phiên bản" value={`${v.submittedByName ?? '—'} · ${v.submittedVersion ?? ''}`} />}
          {v.transmittalNo && <Info label="Số transmittal" value={v.transmittalNo} />}
          {v.responseStatus && <Info label="Tình trạng phản hồi" value={v.responseStatus} />}
          {v.approvedAt && <Info label="Ký duyệt" value={`${v.approverName} · ${fmtDate(v.approvedAt)}`} />}
          {v.rejectedAt && <Info label="Trả về" value={`${v.rejectedByName} · ${fmtDate(v.rejectedAt)}`} />}
        </dl>
        {v.approvalComments && (
          <div className="rounded-md bg-amber-50 p-2 text-sm text-amber-900"><b>Ý kiến của bên duyệt:</b> {v.approvalComments}</div>
        )}
        {v.rejectionNote && <div className="rounded-md bg-red-50 p-2 text-sm text-red-800"><b>Nội dung yêu cầu:</b> {v.rejectionNote}</div>}

        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Chữ ký ({signatures.filter((x) => !x.voidedAt).length})</span>
            {canAddSignature && <Button variant="ghost" size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={onAddSignature}>Bổ sung chữ ký</Button>}
          </div>
          {signatures.length === 0 ? (
            <p className="text-sm text-slate-400">Chưa có chữ ký</p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-md border border-slate-200 text-sm">
              {signatures.map((s) => (
                <li key={s.id} className={clsx('flex flex-wrap gap-x-3 px-3 py-1.5', s.voidedAt && 'bg-slate-50 text-slate-400 line-through')} title={s.voidReason ?? undefined}>
                  <span className="font-medium">{s.signerName}</span>
                  <span className="text-slate-600">{SIGN_ROLE_LABELS[s.signRole] ?? s.signRole}</span>
                  {s.organization && <span className="text-slate-500">{s.organization}</span>}
                  <span className="text-slate-500">{fmtDate(s.signedAt)}</span>
                  <span className="text-xs text-slate-400">{SIGN_METHOD[s.method]}{s.attachmentId ? ' · có minh chứng' : ''}</span>
                  {s.voidedAt && <span className="text-xs no-underline">Đã huỷ: {s.voidReason}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Phiếu nghiệm thu đang tham chiếu ({references.length})</div>
          {references.length === 0 ? (
            <p className="text-sm text-slate-400">Chưa có phiếu nào tham chiếu revision này</p>
          ) : (
            <ul className="text-sm">{references.map((r) => <li key={r.id}>{r.entityLabel ?? r.entityType} {r.isOpen ? <Badge tone="amber">Đang mở</Badge> : <Badge tone="gray">Đã ký</Badge>}</li>)}</ul>
          )}
        </div>

        <div>
          <button className="text-xs font-semibold uppercase tracking-wide text-brand-700 hover:underline" onClick={() => setShowFiles((s) => !s)}>
            {showFiles ? 'Ẩn file đính kèm' : 'Xem file đính kèm'}
          </button>
          {showFiles && (
            <div className="mt-2">
              <AttachmentsPanel entityType="document_version" entityId={v.id} kinds={['OTHER']} canUpload={!dead} />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function Info({ label, value }: { label: string; value?: string | null }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-slate-800">{value || '—'}</dd>
    </div>
  );
}

function SignatureModal({ version, onClose, onDone }: { version: DocumentVersion; onClose: () => void; onDone: () => void }) {
  const { projectId } = useProject();
  const toast = useToast();
  const [f, setF] = useState({ signerName: '', organization: '', signRole: 'CHECKED', signedAt: new Date().toISOString().slice(0, 10), method: 'WET_SCAN', note: '' });
  const [file, setFile] = useState<File | null>(null);
  const m = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append('payload', JSON.stringify(f));
      if (file) fd.append('file', file);
      return api.upload(`/projects/${projectId}/document-versions/${version.id}/signatures`, fd);
    },
    onSuccess: () => {
      toast.success('Đã ghi nhận chữ ký');
      onDone();
      onClose();
    },
    onError: toast.error,
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((s) => ({ ...s, [k]: e.target.value }));
  return (
    <Modal
      open
      onClose={onClose}
      title={`Bổ sung chữ ký — Rev.${version.revision}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Huỷ bỏ</Button>
          <Button loading={m.isPending} onClick={() => m.mutate()}>Lưu</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Người ký" required><input className="input" value={f.signerName} onChange={set('signerName')} autoFocus /></Field>
        <Field label="Vai trò ký" required>
          <select className="input" value={f.signRole} onChange={set('signRole')}>
            {Object.entries(SIGN_ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Đơn vị"><input className="input" value={f.organization} onChange={set('organization')} /></Field>
        <Field label="Ngày ký" required><input type="date" className="input" value={f.signedAt} onChange={set('signedAt')} /></Field>
        <Field label="Hình thức">
          <select className="input" value={f.method} onChange={set('method')}>
            {Object.entries(SIGN_METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="File minh chứng">
          <input type="file" accept=".pdf,image/*" className="input py-1.5" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </Field>
      </div>
    </Modal>
  );
}

function CompareModal({ versions, onClose }: { versions: DocumentVersion[]; onClose: () => void }) {
  const [a, setA] = useState(versions[1]?.id ?? versions[0].id);
  const [b, setB] = useState(versions[0].id);
  const va = versions.find((v) => v.id === a)!;
  const vb = versions.find((v) => v.id === b)!;
  const rows: [string, (v: DocumentVersion) => React.ReactNode][] = [
    ['Trạng thái', (v) => <StatusBadge map={DOC_STATUS} value={v.status} />],
    ['Mã duyệt', (v) => (v.approvalCode ? `${v.approvalCode.code} — ${v.approvalCode.description}` : '—')],
    ['Ngày tạo', (v) => fmtDate(v.createdAt)],
    ['Người ký / ngày ký', (v) => (v.signerName ? `${v.signerName} · ${fmtDate(v.signedAt)}` : '—')],
    ['Ngày trình / bên nhận', (v) => (v.submittedAt ? `${fmtDate(v.submittedAt)} · ${v.submittedTo}` : '—')],
    ['Người duyệt / ngày duyệt', (v) => (v.approverName ? `${v.approverName} · ${fmtDate(v.approvedAt)}` : '—')],
    ['Ý kiến', (v) => v.approvalComments || v.rejectionNote || '—'],
  ];
  return (
    <Modal open onClose={onClose} title="So sánh hai revision" size="lg">
      <table className="table-base">
        <thead>
          <tr>
            <th />
            <th>
              <select className="input py-1" value={a} onChange={(e) => setA(e.target.value)}>
                {versions.map((v) => <option key={v.id} value={v.id}>Rev.{v.revision}</option>)}
              </select>
            </th>
            <th>
              <select className="input py-1" value={b} onChange={(e) => setB(e.target.value)}>
                {versions.map((v) => <option key={v.id} value={v.id}>Rev.{v.revision}</option>)}
              </select>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map(([label, fn]) => (
            <tr key={label}>
              <td className="font-medium text-slate-600">{label}</td>
              <td>{fn(va)}</td>
              <td>{fn(vb)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  );
}
