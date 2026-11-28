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
  IMPORT: 'Nhập Excel',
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
  DEFECT_FIX_UPDATE: 'Cập nhật khắc phục',
  DEFECT_RECHECK_CLOSE: 'Kiểm tra lại, đóng lỗi',
  DEFECT_VOID: 'Huỷ lỗi ghi nhầm',
  CONFIG_CATALOG: 'Cấu hình danh mục, checklist',
  PROJECT_STRUCTURE: 'Cấu trúc dự án, vị trí, nhập Excel',
  PROJECT_SETTINGS: 'Thông tin dự án, thành viên',
  DELETE_UNSIGNED: 'Xoá dữ liệu chưa ký',
  VOID_SIGNED: 'Huỷ dữ liệu đã ký',
  STATUS_CORRECTION: 'Sửa nhầm trạng thái',
  REPORT_VIEW: 'Xem Dashboard, xuất báo cáo',
  UPLOAD: 'Tải file lên',
};

export const ATTACHMENT_KINDS: Record<string, string> = {
  BEFORE: 'Trước thi công',
  DURING: 'Trong thi công',
  AFTER: 'Sau thi công',
  DEFECT: 'Lỗi',
  AFTER_FIX: 'Sau khắc phục',
  MINUTES: 'Biên bản',
  SIGNED: 'Bản đã ký',
  APPROVED: 'Bản đã duyệt',
  COMMENT: 'Ý kiến',
  IMPORT: 'File nhập',
  OTHER: 'Khác',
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
export const fmtSize = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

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
