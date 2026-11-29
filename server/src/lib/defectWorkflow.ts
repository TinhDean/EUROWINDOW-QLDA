import type { DefectSource, DefectStatus } from '@prisma/client';
import type { MissingCondition } from './errors.js';
import type { Action } from './permissions.js';

/**
 * Quản lý lỗi (mục 7). Phân biệt rõ lỗi PHÁT HIỆN và lỗi ĐÃ KHẮC PHỤC:
 * "Đã khắc phục" chỉ được đặt sau khi QA/QC kiểm tra lại Đạt.
 *
 *  (mới)          → Mới phát hiện   : tạo lỗi — có vị trí, mô tả, mức độ, ít nhất một ảnh
 *  Mới phát hiện  → Đã báo cáo      : REPORT — đã giao đơn vị chịu trách nhiệm, người xử lý, hạn khắc phục
 *  Đã báo cáo     → Đang khắc phục  : START
 *  Đang khắc phục → Chờ kiểm tra lại: SUBMIT_FIX — biện pháp khắc phục + ảnh sau khắc phục
 *  Chờ kiểm tra lại → Đã khắc phục  : RECHECK (PASS) — QA/QC
 *  Chờ kiểm tra lại → Đang khắc phục: RECHECK (FAIL) — tăng số lần khắc phục
 *  Đã khắc phục   → Đóng lỗi        : CLOSE — lỗi do tư vấn nêu cần biên bản xác nhận của tư vấn
 *  Bất kỳ trước Đóng lỗi → Huỷ      : VOID — Trưởng bộ phận hồ sơ, Chỉ huy trưởng; có lý do
 */
export type DefectAction = 'REPORT' | 'START' | 'SUBMIT_FIX' | 'RECHECK' | 'CLOSE' | 'VOID';

export const DEFECT_STATUS_LABEL: Record<DefectStatus, string> = {
  NEW: 'Mới phát hiện',
  REPORTED: 'Đã báo cáo',
  IN_PROGRESS: 'Đang khắc phục',
  AWAITING_RECHECK: 'Chờ kiểm tra lại',
  FIXED: 'Đã khắc phục',
  CLOSED: 'Đóng lỗi',
  VOIDED: 'Đã huỷ',
};

export const SOURCE_LABEL: Record<DefectSource, string> = {
  INTERNAL: 'Nội bộ',
  SUPERVISOR: 'Tư vấn giám sát',
  INVESTOR: 'Chủ đầu tư',
  SUSPECT_LOT: 'Lô vật tư nghi vấn',
};

/** Lỗi còn mở (chưa đóng, chưa huỷ). "Đã khắc phục" vẫn là mở cho tới khi đóng. */
export const OPEN_STATUSES: DefectStatus[] = ['NEW', 'REPORTED', 'IN_PROGRESS', 'AWAITING_RECHECK', 'FIXED'];
/** Lỗi đã được khắc phục xong về mặt kỹ thuật (QA/QC kiểm tra lại đạt). */
export const RESOLVED_STATUSES: DefectStatus[] = ['FIXED', 'CLOSED'];
/** Lỗi đang chờ xử lý — dùng để tính quá hạn (đã khắc phục thì không còn quá hạn). */
export const PENDING_FIX_STATUSES: DefectStatus[] = ['NEW', 'REPORTED', 'IN_PROGRESS', 'AWAITING_RECHECK'];

/** Mã mức độ "Nghiêm trọng" — chặn trình tư vấn tự bật (tên hiển thị cấu hình được trong danh mục). */
export const CRITICAL_SEVERITY_CODE = 'CRITICAL';

interface Rule {
  from: DefectStatus[];
  to: DefectStatus | 'BY_RESULT';
  permission: Action;
}
export const RULES: Record<DefectAction, Rule> = {
  REPORT: { from: ['NEW'], to: 'REPORTED', permission: 'DEFECT_ASSIGN' },
  START: { from: ['REPORTED'], to: 'IN_PROGRESS', permission: 'DEFECT_FIX_UPDATE' },
  SUBMIT_FIX: { from: ['IN_PROGRESS'], to: 'AWAITING_RECHECK', permission: 'DEFECT_FIX_UPDATE' },
  RECHECK: { from: ['AWAITING_RECHECK'], to: 'BY_RESULT', permission: 'DEFECT_RECHECK_CLOSE' },
  CLOSE: { from: ['FIXED'], to: 'CLOSED', permission: 'DEFECT_RECHECK_CLOSE' },
  VOID: { from: ['NEW', 'REPORTED', 'IN_PROGRESS', 'AWAITING_RECHECK', 'FIXED'], to: 'VOIDED', permission: 'DEFECT_VOID' },
};

export function targetFor(action: DefectAction, from: DefectStatus, recheckResult?: 'PASS' | 'FAIL'): DefectStatus | null {
  const r = RULES[action];
  if (!r.from.includes(from)) return null;
  if (r.to === 'BY_RESULT') return recheckResult === 'PASS' ? 'FIXED' : recheckResult === 'FAIL' ? 'IN_PROGRESS' : null;
  return r.to;
}

export interface DefectState {
  source: DefectSource;
  responsibleOrgId: string | null;
  responsibleText: string | null;
  assigneeId: string | null;
  dueDate: Date | null;
  detectedAt: Date;
}

export interface DefectActionInput {
  fixMeasure?: string | null;
  afterFixPhotoCount: number;
  recheckResult?: 'PASS' | 'FAIL' | null;
  supervisorDocCount: number;
  reason?: string | null;
}

/** Điều kiện của từng thao tác — trả về danh sách điều kiện còn thiếu. */
export function missingForDefectAction(action: DefectAction, d: DefectState, input: DefectActionInput): MissingCondition[] {
  const m: MissingCondition[] = [];
  switch (action) {
    case 'REPORT':
      if (!d.responsibleOrgId && !d.responsibleText?.trim()) m.push({ code: 'responsible', message: 'Giao đơn vị chịu trách nhiệm' });
      if (!d.assigneeId) m.push({ code: 'assignee', message: 'Giao người phụ trách xử lý' });
      if (!d.dueDate) m.push({ code: 'dueDate', message: 'Nhập hạn khắc phục' });
      break;
    case 'SUBMIT_FIX':
      if (!input.fixMeasure?.trim()) m.push({ code: 'fixMeasure', message: 'Nhập biện pháp khắc phục' });
      if (input.afterFixPhotoCount < 1) m.push({ code: 'afterFixPhoto', message: 'Đính ảnh sau khắc phục' });
      break;
    case 'RECHECK':
      if (!input.recheckResult) m.push({ code: 'recheckResult', message: 'Chọn kết quả kiểm tra lại (Đạt / Không đạt)' });
      if (input.recheckResult === 'FAIL' && !input.reason?.trim()) m.push({ code: 'reason', message: 'Ghi nội dung chưa đạt khi kiểm tra lại' });
      break;
    case 'CLOSE':
      if (d.source === 'SUPERVISOR' && input.supervisorDocCount < 1) m.push({ code: 'supervisorDoc', message: 'Lỗi do tư vấn nêu: đính biên bản xác nhận của tư vấn trước khi đóng' });
      break;
    case 'VOID':
      if (!input.reason?.trim() || input.reason.trim().length < 3) m.push({ code: 'reason', message: 'Nhập lý do huỷ' });
      break;
  }
  return m;
}

/** Điều kiện tạo lỗi mới (mục 7.3): có vị trí, mô tả, mức độ, ít nhất một ảnh. */
export function missingForCreate(input: { positionId?: string | null; description?: string | null; severityId?: string | null; photoCount: number }): MissingCondition[] {
  const m: MissingCondition[] = [];
  if (!input.positionId) m.push({ code: 'position', message: 'Chọn vị trí sản phẩm' });
  if (!input.description?.trim()) m.push({ code: 'description', message: 'Nhập mô tả lỗi' });
  if (!input.severityId) m.push({ code: 'severity', message: 'Chọn mức độ lỗi' });
  if (input.photoCount < 1) m.push({ code: 'photo', message: 'Đính ít nhất một ảnh lỗi' });
  return m;
}

/** Hạn khắc phục mặc định theo mức độ — số ngày do quản trị dự án nhập (không có số mặc định của hệ thống). */
export function defaultDueDate(project: { defectDueDays: unknown }, severityCode: string, detectedAt: Date): Date | null {
  const days = ((project.defectDueDays ?? {}) as Record<string, number>)[severityCode];
  if (days == null || !Number.isFinite(days)) return null;
  return new Date(detectedAt.getTime() + days * 86_400_000);
}

export function isOverdue(d: { status: DefectStatus; dueDate: Date | null; voidedAt?: Date | null }, now = new Date()): boolean {
  return !!d.dueDate && !d.voidedAt && PENDING_FIX_STATUSES.includes(d.status) && d.dueDate.getTime() < now.getTime();
}
