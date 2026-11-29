import type {
  DispositionStatus,
  DispositionType,
  MaterialInspectionStatus,
  MaterialLineResult,
  MinutesSignStatus,
  SupervisorApprovalStatus,
} from '@prisma/client';
import type { MissingCondition } from './errors.js';
import type { Action } from './permissions.js';

/**
 * Nghiệp vụ nghiệm thu vật liệu đầu vào (mục 5). Nguyên tắc:
 *  - Hệ thống KHÔNG tự kết luận Đạt: chỉ gợi ý; người kiểm tra xác nhận từng dòng và kết luận phiếu.
 *  - Ba trạng thái tách biệt: kiểm tra / ký biên bản / duyệt của tư vấn.
 *  - Phần không đạt phải có hướng xử lý, mỗi hướng do đúng vai trò xác nhận.
 *  - Lô chỉ được dùng khi kiểm tra Đạt (hoặc chấp nhận có điều kiện) và biên bản đã ký đủ.
 */

const EPS = 1e-6;
export const round3 = (n: number) => Math.round(n * 1000) / 1000;
const eq = (a: number, b: number) => Math.abs(a - b) < EPS;

export const INSPECTION_STATUS_LABEL: Record<MaterialInspectionStatus, string> = {
  NOT_INSPECTED: 'Chưa kiểm tra',
  INSPECTING: 'Đang kiểm tra',
  PASSED: 'Đạt',
  FAILED: 'Không đạt',
  PARTIAL: 'Đạt một phần',
  AWAITING_DOCS: 'Chờ bổ sung hồ sơ',
  PENDING_ACTION: 'Chờ xử lý',
};

export const LINE_RESULT_LABEL: Record<MaterialLineResult, string> = {
  NOT_INSPECTED: 'Chưa kiểm tra',
  PASSED: 'Đạt',
  FAILED: 'Không đạt',
  AWAITING_DOCS: 'Chờ bổ sung hồ sơ',
  PENDING_ACTION: 'Chờ xử lý',
};

export const DISPOSITION_LABEL: Record<DispositionType, string> = {
  RETURN: 'Trả hàng',
  EXCHANGE: 'Đổi hàng',
  QUARANTINE: 'Cách ly',
  CONDITIONAL: 'Chấp nhận có điều kiện',
};

/** Loại hồ sơ được phép tham chiếu ở phiếu vật liệu (mục 4.6). */
export const MATERIAL_REFERENCE_TYPES = ['MAT', 'CAT', 'SD', 'MSUB', 'SAMPLE'];

/** Vai trò ký bắt buộc mặc định của biên bản vật liệu; dự án cấu hình lại tại Thông tin dự án. */
export const DEFAULT_MATERIAL_SIGN_ROLES = ['PREPARED', 'SUPPLIER_REP', 'SUPERVISOR'];

export function requiredRolesFor(project: { requiredSignRoles: unknown }, minutesType = 'material_inspection'): string[] {
  const cfg = (project.requiredSignRoles ?? {}) as Record<string, string[]>;
  const roles = cfg[minutesType];
  return Array.isArray(roles) && roles.length ? roles : DEFAULT_MATERIAL_SIGN_ROLES;
}

export interface LineQty {
  deliveredQty: number;
  passedQty: number;
  failedQty: number;
}

/** Số lượng hợp lệ: không âm, tổng đạt + không đạt không vượt số lượng giao. */
export function validateQuantities(l: LineQty): MissingCondition[] {
  const m: MissingCondition[] = [];
  if (!(l.deliveredQty > 0)) m.push({ code: 'deliveredQty', message: 'Số lượng giao phải lớn hơn 0' });
  if (l.passedQty < 0 || l.failedQty < 0) m.push({ code: 'negativeQty', message: 'Số lượng không được âm' });
  if (l.passedQty + l.failedQty > l.deliveredQty + EPS) {
    m.push({ code: 'qtyExceeded', message: `Tổng đạt (${l.passedQty}) và không đạt (${l.failedQty}) vượt số lượng giao (${l.deliveredQty})` });
  }
  return m;
}

/** Điều kiện ghi nhận một kết quả cho dòng vật tư. */
export function missingForLineResult(result: MaterialLineResult, l: LineQty & { confirmed: boolean; note?: string | null }): MissingCondition[] {
  const m = validateQuantities(l);
  if (result === 'NOT_INSPECTED') return m;
  if (!l.confirmed) m.push({ code: 'confirm', message: 'Người kiểm tra phải xác nhận kết quả (hệ thống không tự kết luận)' });
  if (result === 'PASSED') {
    if (l.failedQty > EPS) m.push({ code: 'passedHasFailed', message: 'Dòng Đạt không được có số lượng không đạt' });
    if (!eq(l.passedQty, l.deliveredQty)) m.push({ code: 'passedQty', message: 'Dòng Đạt: số lượng đạt phải bằng số lượng giao' });
  }
  if (result === 'FAILED') {
    if (!(l.failedQty > EPS)) m.push({ code: 'failedQty', message: 'Dòng Không đạt phải có số lượng không đạt' });
    if (!eq(l.passedQty + l.failedQty, l.deliveredQty)) m.push({ code: 'qtyIncomplete', message: 'Dòng Không đạt: số lượng đạt + không đạt phải bằng số lượng giao' });
  }
  if ((result === 'AWAITING_DOCS' || result === 'PENDING_ACTION') && !l.note?.trim()) {
    m.push({ code: 'resultNote', message: 'Ghi rõ hồ sơ cần bổ sung / nội dung chờ xử lý' });
  }
  return m;
}

/** Gợi ý kết luận phiếu theo kết quả các dòng — CHỈ là gợi ý, người kiểm tra quyết định. */
export function suggestConclusion(lines: { result: MaterialLineResult; passedQty: number }[]): MaterialInspectionStatus | null {
  if (lines.length === 0 || lines.some((l) => l.result === 'NOT_INSPECTED')) return null;
  if (lines.some((l) => l.result === 'AWAITING_DOCS')) return 'AWAITING_DOCS';
  if (lines.some((l) => l.result === 'PENDING_ACTION')) return 'PENDING_ACTION';
  if (lines.every((l) => l.result === 'PASSED')) return 'PASSED';
  if (lines.some((l) => l.passedQty > EPS)) return 'PARTIAL';
  return 'FAILED';
}

/** Điều kiện kết luận phiếu ở một trạng thái. */
export function missingForConclusion(
  to: MaterialInspectionStatus,
  lines: (LineQty & { id: string; materialName: string; result: MaterialLineResult; dispositionQty: number })[],
  link?: string,
): MissingCondition[] {
  const m: MissingCondition[] = [];
  if (lines.length === 0) m.push({ code: 'noLines', message: 'Phiếu chưa có dòng vật tư', link });
  const pending = lines.filter((l) => l.result === 'NOT_INSPECTED');
  // Dòng "Chờ bổ sung hồ sơ" / "Chờ xử lý" chưa có kết quả dứt khoát → chưa kết luận cuối được
  const undecided = lines.filter((l) => l.result === 'AWAITING_DOCS' || l.result === 'PENDING_ACTION');
  if (['PASSED', 'FAILED', 'PARTIAL'].includes(to) && pending.length) {
    m.push({ code: 'linesPending', message: `Còn ${pending.length} dòng chưa ghi kết quả: ${pending.map((l) => l.materialName).join(', ')}`, link });
  }
  if (['PASSED', 'FAILED', 'PARTIAL'].includes(to) && undecided.length) {
    m.push({
      code: 'linesUndecided',
      message: `Còn ${undecided.length} dòng chờ bổ sung hồ sơ / chờ xử lý: ${undecided.map((l) => l.materialName).join(', ')} — ghi kết quả Đạt/Không đạt trước, hoặc kết luận "Chờ bổ sung hồ sơ"`,
      link,
    });
  }
  if (to === 'PASSED' && lines.some((l) => l.result !== 'PASSED' && l.result !== 'NOT_INSPECTED')) {
    m.push({ code: 'notAllPassed', message: 'Kết luận Đạt khi mọi dòng đều Đạt', link });
  }
  if (to === 'FAILED' && lines.some((l) => l.passedQty > EPS)) {
    m.push({ code: 'hasPassed', message: 'Có dòng còn số lượng đạt — kết luận Đạt một phần', link });
  }
  if (to === 'PARTIAL') {
    if (!lines.some((l) => l.passedQty > EPS)) m.push({ code: 'noPassed', message: 'Không có số lượng đạt — kết luận Không đạt', link });
    if (!lines.some((l) => l.failedQty > EPS)) m.push({ code: 'noFailed', message: 'Không có số lượng không đạt — kết luận Đạt', link });
  }
  if (['FAILED', 'PARTIAL'].includes(to)) {
    for (const l of lines) {
      if (l.failedQty > EPS && l.dispositionQty + EPS < l.failedQty) {
        m.push({ code: `disposition:${l.id}`, message: `${l.materialName}: phần không đạt ${l.failedQty} chưa có đủ hướng xử lý (mới ${l.dispositionQty})`, link });
      }
    }
  }
  return m;
}

/** Trạng thái ký biên bản tính từ các chữ ký còn hiệu lực và danh sách vai trò bắt buộc. */
export function signStatusFrom(minutesCreated: boolean, signedRoles: string[], requiredRoles: string[]): MinutesSignStatus {
  if (!minutesCreated) return 'NOT_CREATED';
  if (signedRoles.length === 0) return 'CREATED_UNSIGNED';
  return requiredRoles.every((r) => signedRoles.includes(r)) ? 'SIGNED_ALL' : 'PARTIALLY_SIGNED';
}

/** Quyền xác nhận từng hướng xử lý (mục 5.5 / ma trận 9.2). */
export const DISPOSITION_CONFIRM_PERMISSION: Record<DispositionType, Action> = {
  RETURN: 'DISPOSITION_RETURN_EXCHANGE',
  EXCHANGE: 'DISPOSITION_RETURN_EXCHANGE',
  QUARANTINE: 'DISPOSITION_QUARANTINE',
  CONDITIONAL: 'DISPOSITION_CONDITIONAL',
};

export interface DispositionInput {
  type: DispositionType;
  quantity: number;
  returnDate?: Date | null;
  returnDocNo?: string | null;
  quarantineLocation?: string | null;
  reason?: string | null;
  deadline?: Date | null;
  conditions?: string | null;
  usageScope?: string | null;
}

/** Thông tin bắt buộc theo hướng xử lý. */
export function missingForDisposition(d: DispositionInput, remainingFailed: number): MissingCondition[] {
  const m: MissingCondition[] = [];
  const blank = (v?: string | null) => !v || !v.trim();
  if (!(d.quantity > 0)) m.push({ code: 'quantity', message: 'Số lượng xử lý phải lớn hơn 0' });
  if (d.quantity > remainingFailed + EPS) m.push({ code: 'quantityExceeded', message: `Số lượng xử lý vượt phần không đạt còn lại (${round3(remainingFailed)})` });
  if (d.type === 'RETURN') {
    if (!d.returnDate) m.push({ code: 'returnDate', message: 'Nhập ngày trả' });
    if (blank(d.returnDocNo)) m.push({ code: 'returnDocNo', message: 'Nhập chứng từ trả hàng' });
  }
  if (d.type === 'QUARANTINE') {
    if (blank(d.quarantineLocation)) m.push({ code: 'quarantineLocation', message: 'Nhập vị trí cách ly' });
    if (blank(d.reason)) m.push({ code: 'reason', message: 'Nhập lý do cách ly' });
    if (!d.deadline) m.push({ code: 'deadline', message: 'Nhập hạn xử lý' });
  }
  if (d.type === 'CONDITIONAL') {
    if (blank(d.conditions)) m.push({ code: 'conditions', message: 'Nhập điều kiện chấp nhận' });
    if (blank(d.usageScope)) m.push({ code: 'usageScope', message: 'Nhập phạm vi sử dụng' });
  }
  return m;
}

export type LotUsability = 'USABLE' | 'USABLE_CONDITIONAL' | 'NOT_YET' | 'BLOCKED';

/**
 * Lô (mã lô trên dòng vật tư) có được dùng để lắp đặt không.
 * Được dùng khi: dòng có số lượng đạt (hoặc chấp nhận có điều kiện đã xác nhận), phiếu kết luận Đạt / Đạt một phần,
 * biên bản Đã ký đủ, và (nếu dự án yêu cầu) tư vấn đã xác nhận đạt. Phần cách ly luôn bị khoá.
 */
export function lotUsability(
  line: { result: MaterialLineResult; passedQty: number; dispositions: { type: DispositionType; status: DispositionStatus; quantity: number }[] },
  inspection: { inspectionStatus: MaterialInspectionStatus; signStatus: MinutesSignStatus; approvalStatus: SupervisorApprovalStatus; voidedAt: Date | null },
  project: { lotRequiresSupervisor: boolean },
): { status: LotUsability; usableQty: number; conditionalQty: number; quarantinedQty: number; reasons: string[] } {
  const confirmed = line.dispositions.filter((d) => d.status === 'CONFIRMED');
  const conditionalQty = round3(confirmed.filter((d) => d.type === 'CONDITIONAL').reduce((s, d) => s + d.quantity, 0));
  const quarantinedQty = round3(confirmed.filter((d) => d.type === 'QUARANTINE').reduce((s, d) => s + d.quantity, 0));
  const reasons: string[] = [];
  if (inspection.voidedAt) reasons.push('Phiếu đã huỷ');
  if (!['PASSED', 'PARTIAL'].includes(inspection.inspectionStatus) && !(conditionalQty > 0 && inspection.inspectionStatus === 'FAILED')) {
    reasons.push('Phiếu chưa được kết luận Đạt / Đạt một phần');
  }
  if (inspection.signStatus !== 'SIGNED_ALL') reasons.push('Biên bản chưa ký đủ');
  if (project.lotRequiresSupervisor && inspection.approvalStatus !== 'ACCEPTED') reasons.push('Tư vấn chưa xác nhận đạt');
  const usableQty = round3(line.passedQty);
  if (usableQty <= EPS && conditionalQty <= EPS) {
    return { status: 'BLOCKED', usableQty: 0, conditionalQty, quarantinedQty, reasons: ['Không có số lượng đạt', ...reasons] };
  }
  if (reasons.length) return { status: 'NOT_YET', usableQty, conditionalQty, quarantinedQty, reasons };
  return { status: conditionalQty > EPS ? 'USABLE_CONDITIONAL' : 'USABLE', usableQty, conditionalQty, quarantinedQty, reasons };
}
