import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Paperclip, X } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useProject } from '../../lib/project';
import { useAuth } from '../../lib/auth';
import { useToast } from '../../components/Toast';
import { Button, ErrorBox, Field, MissingList, Modal, StatusBadge } from '../../components/ui';
import { DOC_STATUS, SIGN_METHOD, SIGN_ROLE_LABELS } from '../../lib/labels';
import type { ApprovalCode, DocumentVersion } from '../../lib/types';

export type DocAction = 'SIGN' | 'SUBMIT' | 'APPROVE' | 'REJECT' | 'VOID' | 'CORRECT';

export const ACTION_META: Record<DocAction, { label: string; to?: string; danger?: boolean; fileLabel?: string; fileRequired?: boolean }> = {
  SIGN: { label: 'Ghi nhận đã ký', to: 'SIGNED', fileLabel: 'Bản scan / PDF đã ký (khuyến nghị)' },
  SUBMIT: { label: 'Trình duyệt', to: 'SUBMITTED', fileLabel: 'Phiếu trình (transmittal) nếu có' },
  APPROVE: { label: 'Ghi nhận Đã ký duyệt', to: 'APPROVED', fileLabel: 'File hồ sơ đã duyệt hoặc văn bản phản hồi', fileRequired: true },
  REJECT: { label: 'Ghi nhận Bị trả về', to: 'REJECTED', fileLabel: 'File ý kiến của bên duyệt' },
  VOID: { label: 'Huỷ revision', to: 'VOIDED', danger: true },
  CORRECT: { label: 'Sửa nhầm trạng thái', danger: true },
};

const CORRECTION_TARGET: Record<string, string> = { SIGNED: 'UNSIGNED', SUBMITTED: 'SIGNED', APPROVED: 'SUBMITTED', REJECTED: 'SUBMITTED' };
const today = () => new Date().toISOString().slice(0, 10);

export function TransitionModal({
  version,
  documentCode,
  action,
  codes,
  onClose,
  onDone,
}: {
  version: DocumentVersion;
  documentCode: string;
  action: DocAction;
  codes: ApprovalCode[];
  onClose: () => void;
  onDone: () => void;
}) {
  const { projectId } = useProject();
  const { user } = useAuth();
  const toast = useToast();
  const meta = ACTION_META[action];
  const [files, setFiles] = useState<File[]>([]);
  const [f, setF] = useState<Record<string, string>>({
    signerName: '',
    signerRole: 'PREPARED',
    signerOrganization: '',
    signMethod: 'WET_SCAN',
    signedAt: today(),
    submittedAt: today(),
    submittedTo: '',
    submittedVersion: version.revision,
    transmittalNo: '',
    approvalCodeId: '',
    approverName: '',
    approvedAt: today(),
    approvalComments: '',
    rejectedByName: '',
    rejectedAt: today(),
    rejectionNote: '',
    reason: '',
  });
  const [needConfirm, setNeedConfirm] = useState<{ entityLabel?: string | null; entityType: string }[] | null>(null);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((s) => ({ ...s, [k]: e.target.value }));

  const approveCodes = codes.filter((c) => c.active && c.group !== 'REJECTED');
  const rejectCodes = codes.filter((c) => c.active && c.group === 'REJECTED');
  const selectedCode = codes.find((c) => c.id === f.approvalCodeId);

  const m = useMutation({
    mutationFn: (confirm: boolean) => {
      const fd = new FormData();
      fd.append('payload', JSON.stringify({ action, ...f, confirm }));
      files.forEach((file) => fd.append('files', file));
      return api.upload(`/projects/${projectId}/document-versions/${version.id}/transition`, fd);
    },
    onSuccess: () => {
      toast.success(`${documentCode} Rev.${version.revision}: ${meta.label.toLowerCase()} thành công`);
      onDone();
      onClose();
    },
    onError: (e) => {
      const d = e instanceof ApiError ? (e.details as { needConfirm?: boolean; references?: { entityLabel?: string; entityType: string }[] } | undefined) : undefined;
      if (d?.needConfirm) setNeedConfirm(d.references ?? []);
    },
  });
  const err = m.error as ApiError | null;
  const to = meta.to ?? CORRECTION_TARGET[version.status];

  return (
    <Modal
      open
      onClose={onClose}
      title={`${meta.label} — ${documentCode} Rev.${version.revision}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Huỷ bỏ</Button>
          <Button variant={meta.danger ? 'danger' : 'primary'} loading={m.isPending} onClick={() => m.mutate(!!needConfirm)}>
            {needConfirm ? 'Vẫn huỷ' : 'Xác nhận'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <StatusBadge map={DOC_STATUS} value={version.status} /> → <StatusBadge map={DOC_STATUS} value={to} />
        </div>
        {(action === 'APPROVE' || action === 'REJECT') && (
          <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Ghi nhận theo văn bản phản hồi của bên duyệt. Hệ thống không tự kết luận Đã ký duyệt.
          </p>
        )}

        {action === 'SIGN' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Người ký" required><input className="input" value={f.signerName} onChange={set('signerName')} autoFocus /></Field>
            <Field label="Vai trò ký" required>
              <select className="input" value={f.signerRole} onChange={set('signerRole')}>
                {Object.entries(SIGN_ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Đơn vị"><input className="input" value={f.signerOrganization} onChange={set('signerOrganization')} /></Field>
            <Field label="Ngày ký" required><input type="date" className="input" value={f.signedAt} onChange={set('signedAt')} /></Field>
            <Field label="Hình thức" className="sm:col-span-2">
              <select className="input" value={f.signMethod} onChange={set('signMethod')}>
                {Object.entries(SIGN_METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <p className="text-xs text-slate-500 sm:col-span-2">Người ghi nhận: {user?.fullName} (ghi thay người ký nếu khác).</p>
          </div>
        )}

        {action === 'SUBMIT' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Ngày trình" required><input type="date" className="input" value={f.submittedAt} onChange={set('submittedAt')} /></Field>
            <Field label="Người hoặc bộ phận nhận" required><input className="input" value={f.submittedTo} onChange={set('submittedTo')} autoFocus /></Field>
            <Field label="Phiên bản trình" required><input className="input" value={f.submittedVersion} onChange={set('submittedVersion')} /></Field>
            <Field label="Số phiếu trình (transmittal)"><input className="input" value={f.transmittalNo} onChange={set('transmittalNo')} /></Field>
            <p className="text-xs text-slate-500 sm:col-span-2">Người trình: {user?.fullName}</p>
          </div>
        )}

        {action === 'APPROVE' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Mã duyệt" required>
              <select className="input" value={f.approvalCodeId} onChange={set('approvalCodeId')}>
                <option value="">— Chọn mã —</option>
                {approveCodes.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.description}</option>)}
              </select>
            </Field>
            <Field label="Người ký duyệt" required><input className="input" value={f.approverName} onChange={set('approverName')} /></Field>
            <Field label="Ngày duyệt" required><input type="date" className="input" value={f.approvedAt} onChange={set('approvedAt')} /></Field>
            <Field label={`Ý kiến kèm theo${selectedCode?.group === 'APPROVED_WITH_COMMENTS' ? '' : ' (nếu có)'}`} required={selectedCode?.group === 'APPROVED_WITH_COMMENTS'} className="sm:col-span-2">
              <textarea className="input" value={f.approvalComments} onChange={set('approvalComments')} />
            </Field>
          </div>
        )}

        {action === 'REJECT' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Mã không duyệt">
              <select className="input" value={f.approvalCodeId} onChange={set('approvalCodeId')}>
                <option value="">— Yêu cầu chỉnh sửa (không mã) —</option>
                {rejectCodes.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.description}</option>)}
              </select>
            </Field>
            <Field label="Người trả" required><input className="input" value={f.rejectedByName} onChange={set('rejectedByName')} /></Field>
            <Field label="Ngày trả" required><input type="date" className="input" value={f.rejectedAt} onChange={set('rejectedAt')} /></Field>
            <Field label="Nội dung yêu cầu" hint="Bắt buộc nếu không đính file ý kiến" className="sm:col-span-2">
              <textarea className="input" value={f.rejectionNote} onChange={set('rejectionNote')} />
            </Field>
          </div>
        )}

        {(action === 'VOID' || action === 'CORRECT') && (
          <Field label="Lý do" required hint={action === 'CORRECT' ? 'Chỉ dùng khi ghi nhận nhầm. Bước cũ vẫn giữ trong lịch sử.' : 'Revision được giữ lại để truy xuất, không bị xoá.'}>
            <textarea className="input" value={f.reason} onChange={set('reason')} autoFocus />
          </Field>
        )}

        {meta.fileLabel && (
          <div>
            <div className="label">
              {meta.fileLabel}
              {meta.fileRequired && <span className="ml-0.5 text-red-600">*</span>}
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50">
              <Paperclip className="h-4 w-4" /> Chọn file (PDF, Word, Excel, ảnh)
              <input type="file" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,image/*" className="hidden" onChange={(e) => { setFiles((s) => [...s, ...Array.from(e.target.files ?? [])]); e.target.value = ''; }} />
            </label>
            {files.length > 0 && (
              <ul className="mt-2 space-y-1 text-sm">
                {files.map((file, i) => (
                  <li key={i} className="flex items-center gap-2">
                    <span className="truncate">{file.name}</span>
                    <button className="text-slate-400 hover:text-red-600" onClick={() => setFiles((s) => s.filter((_, j) => j !== i))} aria-label="Bỏ file"><X className="h-3.5 w-3.5" /></button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {needConfirm && (
          <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            Revision đang được {needConfirm.length} phiếu tham chiếu:
            <ul className="mt-1 list-disc pl-5">{needConfirm.map((r, i) => <li key={i}>{r.entityLabel ?? r.entityType}</li>)}</ul>
          </div>
        )}
        {err && !needConfirm && (
          <div>
            <ErrorBox error={err} />
            <MissingList missing={err.missing?.filter((x) => x.code !== 'invalidTransition')} />
          </div>
        )}
      </div>
    </Modal>
  );
}
