import type { ApprovalGroup, DocumentStatus } from '@prisma/client';
import type { Action } from './permissions.js';
import type { MissingCondition } from './errors.js';

/**
 * Bảng chuyển trạng thái hồ sơ (mục 4.3). Chỉ các chuyển đổi dưới đây được phép;
 * mọi chuyển đổi khác bị backend từ chối.
 *
 *  Chưa ký      → Đã ký          : DOCUMENT_SIGN (QA/QC ghi nhận thay, CHT/GĐDA)
 *  Đã ký        → Trình duyệt    : DOCUMENT_EDIT (QA/QC)
 *  Trình duyệt  → Đã ký duyệt    : DOCUMENT_EDIT — theo văn bản phản hồi, mã nhóm A hoặc B
 *  Trình duyệt  → Bị trả về      : DOCUMENT_EDIT — mã nhóm C
 *  Bị trả về / Đã ký duyệt (B) → revision mới Chưa ký : DOCUMENT_EDIT (xem canCreateRevision)
 *  Đã ký duyệt  → Đã thay thế    : chỉ hệ thống, khi revision mới hơn được ký duyệt
 *  Bất kỳ (trừ Đã thay thế, Đã huỷ) → Đã huỷ : VOID_SIGNED (Admin, GĐDA, CHT), có lý do
 *  Trạng thái kế sau → trạng thái trước (sửa nhầm) : STATUS_CORRECTION (Admin), có lý do
 */
export type DocumentAction = 'SIGN' | 'SUBMIT' | 'APPROVE' | 'REJECT' | 'VOID' | 'CORRECT';

export const ACTION_RULES: Record<Exclude<DocumentAction, 'CORRECT' | 'VOID'>, { from: DocumentStatus; to: DocumentStatus; permission: Action }> = {
  SIGN: { from: 'UNSIGNED', to: 'SIGNED', permission: 'DOCUMENT_SIGN' },
  SUBMIT: { from: 'SIGNED', to: 'SUBMITTED', permission: 'DOCUMENT_EDIT' },
  APPROVE: { from: 'SUBMITTED', to: 'APPROVED', permission: 'DOCUMENT_EDIT' },
  REJECT: { from: 'SUBMITTED', to: 'REJECTED', permission: 'DOCUMENT_EDIT' },
};

/** Bước lùi hợp lệ khi Admin sửa nhầm. */
export const CORRECTION_TARGET: Partial<Record<DocumentStatus, DocumentStatus>> = {
  SIGNED: 'UNSIGNED',
  SUBMITTED: 'SIGNED',
  APPROVED: 'SUBMITTED',
  REJECTED: 'SUBMITTED',
};

export const STATUS_LABEL: Record<DocumentStatus, string> = {
  UNSIGNED: 'Chưa ký',
  SIGNED: 'Đã ký',
  SUBMITTED: 'Trình duyệt',
  APPROVED: 'Đã ký duyệt',
  REJECTED: 'Bị trả về',
  SUPERSEDED: 'Đã thay thế',
  VOIDED: 'Đã huỷ',
};

export interface TransitionInput {
  signerName?: string | null;
  signerRole?: string | null;
  signedAt?: Date | null;
  submittedAt?: Date | null;
  submittedTo?: string | null;
  submittedVersion?: string | null;
  approvalGroup?: ApprovalGroup | null;
  approverName?: string | null;
  approvedAt?: Date | null;
  approvalComments?: string | null;
  rejectedByName?: string | null;
  rejectedAt?: Date | null;
  rejectionNote?: string | null;
  reason?: string | null;
  /** Số file đính kèm gửi cùng thao tác */
  fileCount: number;
}

const blank = (v?: string | null) => !v || v.trim() === '';

/** Kiểm tra điều kiện bắt buộc của một thao tác; trả về danh sách điều kiện còn thiếu. */
export function missingForAction(action: DocumentAction, input: TransitionInput, opts: { now?: Date } = {}): MissingCondition[] {
  const m: MissingCondition[] = [];
  const now = opts.now ?? new Date();
  const notFuture = (d: Date | null | undefined, code: string, label: string) => {
    if (d && d.getTime() > now.getTime() + 24 * 3600 * 1000) m.push({ code, message: `${label} không được ở tương lai` });
  };
  switch (action) {
    case 'SIGN':
      if (blank(input.signerName)) m.push({ code: 'signerName', message: 'Nhập người ký' });
      if (blank(input.signerRole)) m.push({ code: 'signerRole', message: 'Nhập vai trò ký' });
      if (!input.signedAt) m.push({ code: 'signedAt', message: 'Nhập ngày ký' });
      notFuture(input.signedAt, 'signedAtFuture', 'Ngày ký');
      break;
    case 'SUBMIT':
      if (!input.submittedAt) m.push({ code: 'submittedAt', message: 'Nhập ngày trình' });
      if (blank(input.submittedTo)) m.push({ code: 'submittedTo', message: 'Nhập người hoặc bộ phận nhận' });
      if (blank(input.submittedVersion)) m.push({ code: 'submittedVersion', message: 'Nhập phiên bản trình' });
      notFuture(input.submittedAt, 'submittedAtFuture', 'Ngày trình');
      break;
    case 'APPROVE':
      if (!input.approvalGroup) m.push({ code: 'approvalCode', message: 'Chọn mã duyệt' });
      else if (input.approvalGroup === 'REJECTED') m.push({ code: 'approvalCodeGroup', message: 'Mã không duyệt (nhóm C) phải ghi nhận là Bị trả về' });
      if (blank(input.approverName)) m.push({ code: 'approverName', message: 'Nhập người ký duyệt' });
      if (!input.approvedAt) m.push({ code: 'approvedAt', message: 'Nhập ngày duyệt' });
      if (input.fileCount < 1) m.push({ code: 'approvedFile', message: 'Đính kèm file hồ sơ đã duyệt hoặc văn bản phản hồi của bên duyệt' });
      if (input.approvalGroup === 'APPROVED_WITH_COMMENTS' && blank(input.approvalComments)) {
        m.push({ code: 'approvalComments', message: 'Mã duyệt kèm ý kiến (B): nhập ý kiến của bên duyệt' });
      }
      notFuture(input.approvedAt, 'approvedAtFuture', 'Ngày duyệt');
      break;
    case 'REJECT':
      if (input.approvalGroup && input.approvalGroup !== 'REJECTED') m.push({ code: 'approvalCodeGroup', message: 'Mã đã chọn không thuộc nhóm Không duyệt (C)' });
      if (!input.rejectedAt) m.push({ code: 'rejectedAt', message: 'Nhập ngày trả' });
      if (blank(input.rejectedByName)) m.push({ code: 'rejectedByName', message: 'Nhập người trả' });
      if (input.fileCount < 1 && blank(input.rejectionNote)) m.push({ code: 'rejectionNote', message: 'Đính kèm file ý kiến hoặc nhập nội dung yêu cầu' });
      break;
    case 'VOID':
    case 'CORRECT':
      if (blank(input.reason) || (input.reason ?? '').trim().length < 3) m.push({ code: 'reason', message: 'Nhập lý do' });
      break;
  }
  return m;
}

/** Trạng thái được phép thực hiện thao tác (null = thao tác không hợp lệ từ trạng thái này). */
export function targetStatus(action: DocumentAction, from: DocumentStatus): DocumentStatus | null {
  if (action === 'VOID') return from === 'SUPERSEDED' || from === 'VOIDED' ? null : 'VOIDED';
  if (action === 'CORRECT') return CORRECTION_TARGET[from] ?? null;
  const rule = ACTION_RULES[action];
  return rule.from === from ? rule.to : null;
}

export function permissionFor(action: DocumentAction): Action {
  if (action === 'VOID') return 'VOID_SIGNED';
  if (action === 'CORRECT') return 'STATUS_CORRECTION';
  return ACTION_RULES[action].permission;
}

/**
 * Được lập revision mới khi revision mới nhất Bị trả về, hoặc Đã ký duyệt kèm ý kiến (B).
 * Revision mới nhất đã huỷ thì cũng cho lập lại (hồ sơ cần làm lại).
 */
export function canCreateRevision(latest: { status: DocumentStatus; approvalGroup: ApprovalGroup | null } | null): string | null {
  if (!latest) return null;
  if (latest.status === 'REJECTED' || latest.status === 'VOIDED') return null;
  if (latest.status === 'APPROVED' && latest.approvalGroup === 'APPROVED_WITH_COMMENTS') return null;
  if (latest.status === 'APPROVED') return 'Revision hiện tại được duyệt mã A, không cần lập revision mới';
  return `Revision mới nhất đang ở trạng thái "${STATUS_LABEL[latest.status]}", chưa thể lập revision mới`;
}

/** Revision tiếp theo: số (00 → 01) hoặc chữ (A → B); không đoán được thì để người dùng nhập. */
export function nextRevisionLabel(prev: string): string {
  if (/^\d+$/.test(prev)) return String(Number(prev) + 1).padStart(prev.length, '0');
  if (/^[A-Y]$/i.test(prev)) return String.fromCharCode(prev.toUpperCase().charCodeAt(0) + 1);
  const m = /^(.*?)(\d+)$/.exec(prev);
  if (m) return m[1] + String(Number(m[2]) + 1).padStart(m[2].length, '0');
  return `${prev}.1`;
}

/** Hồ sơ chờ quá ngưỡng cảnh báo của dự án. */
export function overdueKind(
  v: { status: DocumentStatus | null; statusAt: Date | null },
  project: { signWaitDays: number | null; approvalWaitDays: number | null },
  now = new Date(),
): 'SIGN' | 'APPROVAL' | null {
  if (!v.status || !v.statusAt) return null;
  const days = (now.getTime() - v.statusAt.getTime()) / 86_400_000;
  if (v.status === 'UNSIGNED' && project.signWaitDays && days > project.signWaitDays) return 'SIGN';
  if (v.status === 'SUBMITTED' && project.approvalWaitDays && days > project.approvalWaitDays) return 'APPROVAL';
  return null;
}
