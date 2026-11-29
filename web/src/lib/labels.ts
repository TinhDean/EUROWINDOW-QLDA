/** Nhãn tiếng Việt + tông màu thống nhất cho mọi trạng thái (luôn hiển thị kèm chữ). */
export type Tone = 'gray' | 'blue' | 'amber' | 'red' | 'green' | 'teal' | 'violet' | 'slate';

export interface StatusDef {
  label: string;
  tone: Tone;
}

export const SITE_STATUS: Record<string, StatusDef> = {
  NOT_READY: { label: 'Chưa có mặt bằng', tone: 'gray' },
  READY: { label: 'Đã có mặt bằng', tone: 'blue' },
  OBSTRUCTED: { label: 'Bị vướng/cấn', tone: 'red' },
  QUALIFIED: { label: 'Đạt điều kiện thi công', tone: 'green' },
  PENDING: { label: 'Chờ xử lý', tone: 'amber' },
};

export const CONSTRUCTION_STATUS: Record<string, StatusDef> = {
  NO_SITE: { label: 'Chưa có mặt bằng', tone: 'gray' },
  SITE_READY: { label: 'Đã có mặt bằng', tone: 'slate' },
  OBSTRUCTED: { label: 'Bị vướng/cấn', tone: 'red' },
  QUALIFIED: { label: 'Đạt điều kiện thi công', tone: 'teal' },
  IN_PROGRESS: { label: 'Đang thi công', tone: 'blue' },
  INSTALLED: { label: 'Đã lắp đặt', tone: 'green' },
};

export const QUALITY_STATUS: Record<string, StatusDef> = {
  NOT_INSPECTED: { label: 'Chưa kiểm tra', tone: 'gray' },
  AWAITING_INTERNAL: { label: 'Chờ nghiệm thu nội bộ', tone: 'amber' },
  FAILED_NEEDS_FIX: { label: 'Không đạt - cần khắc phục', tone: 'red' },
  FIXED_AWAITING_RECHECK: { label: 'Đã khắc phục - chờ kiểm tra lại', tone: 'amber' },
  INTERNAL_PASSED: { label: 'Đạt nghiệm thu nội bộ', tone: 'teal' },
  SUBMITTED_TO_SUPERVISOR: { label: 'Đã trình tư vấn giám sát', tone: 'blue' },
  SUPERVISOR_REQUESTED_FIX: { label: 'Tư vấn yêu cầu khắc phục', tone: 'red' },
  SUPERVISOR_PASSED: { label: 'Đạt nghiệm thu TVGS', tone: 'green' },
};

export const SIGN_STATUS: Record<string, StatusDef> = {
  NOT_CREATED: { label: 'Chưa lập', tone: 'gray' },
  CREATED_UNSIGNED: { label: 'Đã lập chưa ký', tone: 'amber' },
  SIGNED_INTERNAL: { label: 'Đã ký nội bộ', tone: 'blue' },
  SIGNED_ALL: { label: 'Đã ký đủ các bên', tone: 'green' },
};

export const PROJECT_STATUS: Record<string, StatusDef> = {
  ACTIVE: { label: 'Đang triển khai', tone: 'green' },
  PAUSED: { label: 'Tạm dừng', tone: 'amber' },
  HANDED_OVER: { label: 'Đã bàn giao', tone: 'blue' },
  CLOSED: { label: 'Đóng', tone: 'gray' },
};

export const ROLE_LABELS: Record<string, string> = {
  ADMIN: 'Admin dự án',
  PROJECT_DIRECTOR: 'Giám đốc dự án',
  SITE_COMMANDER: 'Chỉ huy trưởng',
  DOCUMENT_CONTROL: 'Bộ phận hồ sơ (QA/QC)',
  SITE_SUPERVISOR: 'Giám sát hiện trường',
  SYSTEM_ADMIN: 'Admin hệ thống',
};

export const ORG_TYPES: Record<string, string> = {
  INVESTOR: 'Chủ đầu tư',
  GENERAL_CONTRACTOR: 'Tổng thầu',
  FACADE_CONTRACTOR: 'Nhà thầu nhôm kính',
  SUPERVISOR: 'Tư vấn giám sát',
  SUPPLIER: 'Nhà cung cấp',
  INSTALLATION_TEAM: 'Đội thi công',
  OTHER: 'Khác',
};

export const CATEGORY_TYPES: Record<string, string> = {
  WORK_ITEM: 'Hạng mục',
  DOCUMENT_TYPE: 'Loại hồ sơ',
  MATERIAL_TYPE: 'Loại vật tư',
  UNIT: 'Đơn vị tính',
  WORK_TYPE: 'Loại công việc',
  DEFECT_TYPE: 'Loại lỗi',
  DEFECT_SEVERITY: 'Mức độ lỗi',
  FIELD_TEST_TYPE: 'Loại thử nghiệm hiện trường',
};

export const ACTION_LABELS: Record<string, string> = {
  CREATE: 'Tạo',
  UPDATE: 'Sửa',
  DELETE: 'Xoá',
  VOID: 'Huỷ',
  STATUS: 'Chuyển trạng thái',
  SIGN: 'Ký',
  CONFIRM: 'Xác nhận',
  LOGIN: 'Đăng nhập',
  EXPORT: 'Xuất dữ liệu',
  IMPORT: 'Thêm vị trí hàng loạt',
  UNDO_IMPORT: 'Hoàn tác nhập',
};

export const PERMISSION_LABELS: Record<string, string> = {
  VIEW: 'Xem dữ liệu dự án',
  DOCUMENT_EDIT: 'Tạo, sửa hồ sơ; ghi mã duyệt',
  DOCUMENT_SIGN: 'Ghi nhận ký hồ sơ',
  INSPECTION_CREATE: 'Tạo phiếu nghiệm thu',
  CHECKLIST_FILL: 'Điền checklist, giá trị đo, ảnh',
  INSPECTION_CONCLUDE: 'Kết luận Đạt / Không đạt',
  SITE_STATUS_UPDATE: 'Cập nhật trạng thái mặt bằng, thi công',
  DISPOSITION_RETURN_EXCHANGE: 'Xác nhận trả hàng, đổi hàng',
  DISPOSITION_QUARANTINE: 'Xác nhận cách ly vật tư',
  DISPOSITION_CONDITIONAL: 'Chấp nhận có điều kiện',
  DEFECT_CREATE: 'Tạo lỗi',
  DEFECT_ASSIGN: 'Báo cáo, giao lỗi (đơn vị, người xử lý, hạn)',
  DEFECT_FIX_UPDATE: 'Cập nhật khắc phục',
  DEFECT_RECHECK_CLOSE: 'Kiểm tra lại, đóng lỗi',
  DEFECT_VOID: 'Huỷ lỗi ghi nhầm',
  CONFIG_CATALOG: 'Cấu hình danh mục, checklist',
  PROJECT_STRUCTURE: 'Cấu trúc dự án, vị trí, thêm hàng loạt',
  PROJECT_SETTINGS: 'Thông tin dự án, thành viên',
  DELETE_UNSIGNED: 'Xoá dữ liệu chưa ký',
  VOID_SIGNED: 'Huỷ dữ liệu đã ký',
  STATUS_CORRECTION: 'Sửa nhầm trạng thái',
  REPORT_VIEW: 'Xem Dashboard, xuất báo cáo',
};

/** Nhãn tổng hợp tiến độ (tính từ ba nhóm trạng thái, không lưu thành trường riêng). */
export function progressLabel(p: { constructionStatus: string; qualityStatus: string; signStatus: string }): StatusDef {
  if (p.constructionStatus === 'INSTALLED' && p.qualityStatus === 'SUPERVISOR_PASSED' && p.signStatus === 'SIGNED_ALL') {
    return { label: 'Hoàn thành', tone: 'green' };
  }
  if (p.qualityStatus !== 'NOT_INSPECTED') return QUALITY_STATUS[p.qualityStatus];
  return CONSTRUCTION_STATUS[p.constructionStatus];
}

export const fmtDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString('vi-VN') : '—');
export const fmtDateTime = (d?: string | null) =>
  d ? new Date(d).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

// ───── Hồ sơ (giai đoạn 2) ─────
export const DOC_STATUS: Record<string, StatusDef> = {
  UNSIGNED: { label: 'Chưa ký', tone: 'gray' },
  SIGNED: { label: 'Đã ký', tone: 'violet' },
  SUBMITTED: { label: 'Trình duyệt', tone: 'blue' },
  APPROVED: { label: 'Đã ký duyệt', tone: 'green' },
  REJECTED: { label: 'Bị trả về', tone: 'red' },
  SUPERSEDED: { label: 'Đã thay thế', tone: 'slate' },
  VOIDED: { label: 'Đã huỷ', tone: 'gray' },
};

export const APPROVAL_GROUP: Record<string, StatusDef> = {
  APPROVED: { label: 'Duyệt (A)', tone: 'green' },
  APPROVED_WITH_COMMENTS: { label: 'Duyệt kèm ý kiến (B)', tone: 'amber' },
  REJECTED: { label: 'Không duyệt (C)', tone: 'red' },
};

export const SIGN_ROLE_LABELS: Record<string, string> = {
  PREPARED: 'Lập',
  CHECKED: 'Kiểm tra',
  APPROVED: 'Phê duyệt',
  SUPPLIER_REP: 'Đại diện nhà cung cấp',
  SUPERVISOR: 'Tư vấn giám sát',
  INVESTOR: 'Chủ đầu tư',
  CONTRACTOR: 'Đại diện nhà thầu',
  OTHER: 'Khác',
};

export const SIGN_METHOD: Record<string, string> = {
  WET_SCAN: 'Ký tay trên bản scan',
  IN_SYSTEM: 'Xác nhận trong hệ thống',
};

// ───── Nghiệm thu vật liệu (giai đoạn 3) ─────
export const MAT_INSPECTION_STATUS: Record<string, StatusDef> = {
  NOT_INSPECTED: { label: 'Chưa kiểm tra', tone: 'gray' },
  INSPECTING: { label: 'Đang kiểm tra', tone: 'blue' },
  PASSED: { label: 'Đạt', tone: 'green' },
  FAILED: { label: 'Không đạt', tone: 'red' },
  PARTIAL: { label: 'Đạt một phần', tone: 'amber' },
  AWAITING_DOCS: { label: 'Chờ bổ sung hồ sơ', tone: 'violet' },
  PENDING_ACTION: { label: 'Chờ xử lý', tone: 'amber' },
};

export const MINUTES_SIGN_STATUS: Record<string, StatusDef> = {
  NOT_CREATED: { label: 'Chưa lập', tone: 'gray' },
  CREATED_UNSIGNED: { label: 'Đã lập chưa ký', tone: 'amber' },
  PARTIALLY_SIGNED: { label: 'Đã ký một phần', tone: 'blue' },
  SIGNED_ALL: { label: 'Đã ký đủ', tone: 'green' },
};

export const SUPERVISOR_STATUS: Record<string, StatusDef> = {
  NOT_SUBMITTED: { label: 'Chưa trình', tone: 'gray' },
  SUBMITTED: { label: 'Đã trình tư vấn', tone: 'blue' },
  ACCEPTED: { label: 'Tư vấn xác nhận đạt', tone: 'green' },
  REJECTED: { label: 'Tư vấn không chấp nhận', tone: 'red' },
};

export const LINE_RESULT: Record<string, StatusDef> = {
  NOT_INSPECTED: { label: 'Chưa kiểm tra', tone: 'gray' },
  PASSED: { label: 'Đạt', tone: 'green' },
  FAILED: { label: 'Không đạt', tone: 'red' },
  AWAITING_DOCS: { label: 'Chờ bổ sung hồ sơ', tone: 'violet' },
  PENDING_ACTION: { label: 'Chờ xử lý', tone: 'amber' },
};

export const DISPOSITION_TYPE: Record<string, StatusDef & { confirmer: string }> = {
  RETURN: { label: 'Trả hàng', tone: 'slate', confirmer: 'Chỉ huy trưởng / Giám đốc dự án' },
  EXCHANGE: { label: 'Đổi hàng', tone: 'blue', confirmer: 'Chỉ huy trưởng / Giám đốc dự án' },
  QUARANTINE: { label: 'Cách ly', tone: 'red', confirmer: 'Bộ phận hồ sơ / Giám đốc dự án' },
  CONDITIONAL: { label: 'Chấp nhận có điều kiện', tone: 'amber', confirmer: 'Giám đốc dự án (kèm văn bản chấp thuận của tư vấn)' },
};

export const DISPOSITION_STATUS: Record<string, StatusDef> = {
  PROPOSED: { label: 'Chờ xác nhận', tone: 'amber' },
  CONFIRMED: { label: 'Đã xác nhận', tone: 'green' },
  VOIDED: { label: 'Đã huỷ', tone: 'gray' },
};

export const LOT_USABILITY: Record<string, StatusDef> = {
  USABLE: { label: 'Được phép sử dụng', tone: 'green' },
  USABLE_CONDITIONAL: { label: 'Được dùng có điều kiện', tone: 'amber' },
  NOT_YET: { label: 'Chưa được dùng', tone: 'gray' },
  BLOCKED: { label: 'Không được dùng', tone: 'red' },
};

export const fmtQty = (n?: number | null) => (n == null ? '—' : n.toLocaleString('vi-VN', { maximumFractionDigits: 3 }));

// ───── Nghiệm thu lắp đặt (giai đoạn 4) ─────
export const STAGE: Record<string, StatusDef & { short: string }> = {
  SITE_CHECK: { label: 'Kiểm tra mặt bằng', short: 'Mặt bằng', tone: 'slate' },
  FRAME: { label: 'Lắp đặt khung', short: 'Khung', tone: 'blue' },
  FINISH: { label: 'Hoàn thiện', short: 'Hoàn thiện', tone: 'teal' },
  INTERNAL: { label: 'Nghiệm thu nội bộ', short: 'NT nội bộ', tone: 'violet' },
  SUPERVISOR: { label: 'Nghiệm thu tư vấn giám sát', short: 'NT TVGS', tone: 'green' },
};

export const ROUND_RESULT: Record<string, StatusDef> = {
  PENDING: { label: 'Đang kiểm tra', tone: 'blue' },
  PASS: { label: 'Đạt', tone: 'green' },
  FAIL: { label: 'Không đạt', tone: 'red' },
};

export const RESULT_TYPE: Record<string, string> = {
  PASS_FAIL: 'Đạt / Không đạt',
  MEASURE: 'Giá trị đo',
  BOTH: 'Giá trị đo + Đạt/Không đạt',
};

// ───── Quản lý lỗi (giai đoạn 5) ─────
export const DEFECT_STATUS: Record<string, StatusDef> = {
  NEW: { label: 'Mới phát hiện', tone: 'red' },
  REPORTED: { label: 'Đã báo cáo', tone: 'amber' },
  IN_PROGRESS: { label: 'Đang khắc phục', tone: 'blue' },
  AWAITING_RECHECK: { label: 'Chờ kiểm tra lại', tone: 'violet' },
  FIXED: { label: 'Đã khắc phục', tone: 'teal' },
  CLOSED: { label: 'Đóng lỗi', tone: 'green' },
  VOIDED: { label: 'Đã huỷ', tone: 'gray' },
};

export const DEFECT_SOURCE: Record<string, StatusDef> = {
  INTERNAL: { label: 'Nội bộ', tone: 'slate' },
  SUPERVISOR: { label: 'Tư vấn giám sát', tone: 'blue' },
  INVESTOR: { label: 'Chủ đầu tư', tone: 'violet' },
  SUSPECT_LOT: { label: 'Lô vật tư nghi vấn', tone: 'amber' },
};

/** Tông màu theo mã mức độ lỗi (tên hiển thị lấy từ danh mục). */
export const SEVERITY_TONE: Record<string, Tone> = { CRITICAL: 'red', MAJOR: 'amber', MINOR: 'slate' };

// ───── Báo cáo (giai đoạn 6) ─────
/**
 * Nhóm tiến độ của vị trí. Màu đã chạy bộ kiểm tra màu (an toàn mù màu cho các ô liền kề):
 * dải xanh một sắc độ cho tiến triển bình thường, màu trạng thái (cam/đỏ/xanh lá) cho vấn đề và hoàn thành,
 * xám trung tính cho "chưa bắt đầu". Luôn đi kèm nhãn chữ và số — không dựa vào màu.
 */
export const PROGRESS: Record<string, { label: string; color: string; tone: Tone }> = {
  NOT_READY: { label: 'Chưa có mặt bằng', color: '#9aa3ad', tone: 'gray' },
  BLOCKED: { label: 'Vướng / chờ xử lý mặt bằng', color: '#f18a59', tone: 'amber' },
  PREPARING: { label: 'Có mặt bằng / đang thi công', color: '#84b9f3', tone: 'blue' },
  INSTALLED: { label: 'Đã lắp – chờ nghiệm thu', color: '#338ced', tone: 'blue' },
  FIXING: { label: 'Không đạt / đang khắc phục', color: '#dc3c3d', tone: 'red' },
  ACCEPTING: { label: 'Đạt nội bộ / đang NT TVGS', color: '#1b64be', tone: 'teal' },
  COMPLETED: { label: 'Hoàn thành', color: '#0aac23', tone: 'green' },
};
export const PROGRESS_ORDER = ['NOT_READY', 'BLOCKED', 'PREPARING', 'INSTALLED', 'FIXING', 'ACCEPTING', 'COMPLETED'];
