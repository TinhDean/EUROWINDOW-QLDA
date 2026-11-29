import type { ProjectRole } from '@prisma/client';

/**
 * Ma trận quyền mặc định (mục 9.2). Admin có thể điều chỉnh từng thành viên qua permissionOverrides.
 * 'own'  = chỉ với dữ liệu do chính mình tạo.
 * 'lead' = chỉ khi thành viên có cờ trưởng bộ phận.
 */
export const ACTIONS = [
  'VIEW',
  'DOCUMENT_EDIT', // Tạo, sửa hồ sơ; ghi mã duyệt
  'DOCUMENT_SIGN', // Ghi nhận ký (Chưa ký -> Đã ký)
  'INSPECTION_CREATE', // Tạo phiếu nghiệm thu
  'CHECKLIST_FILL', // Điền checklist, giá trị đo, ảnh
  'INSPECTION_CONCLUDE', // Kết luận Đạt / Không đạt
  'SITE_STATUS_UPDATE', // Cập nhật trạng thái mặt bằng, thi công
  'DISPOSITION_RETURN_EXCHANGE', // Xác nhận trả hàng, đổi hàng
  'DISPOSITION_QUARANTINE', // Xác nhận cách ly
  'DISPOSITION_CONDITIONAL', // Chấp nhận có điều kiện
  'DEFECT_CREATE',
  'DEFECT_ASSIGN', // Báo cáo / giao lỗi: đơn vị chịu trách nhiệm, người xử lý, hạn
  'DEFECT_FIX_UPDATE',
  'DEFECT_RECHECK_CLOSE',
  'DEFECT_VOID', // Huỷ lỗi ghi nhầm
  'CONFIG_CATALOG', // Cấu hình danh mục, checklist
  'PROJECT_STRUCTURE', // Block, tầng, khu vực, mã SP, vị trí, nhập Excel
  'PROJECT_SETTINGS', // Thông tin dự án, ngưỡng cảnh báo, thành viên
  'DELETE_UNSIGNED',
  'VOID_SIGNED',
  'STATUS_CORRECTION', // Sửa nhầm trạng thái
  'REPORT_VIEW',
  'UPLOAD',
] as const;
export type Action = (typeof ACTIONS)[number];
export type Grant = boolean | 'own' | 'lead';

const fill = (v: Grant) => Object.fromEntries(ACTIONS.map((a) => [a, v])) as Record<Action, Grant>;

export const DEFAULT_MATRIX: Record<ProjectRole, Record<Action, Grant>> = {
  ADMIN: fill(true),
  PROJECT_DIRECTOR: {
    ...fill(false),
    VIEW: true,
    DOCUMENT_SIGN: true,
    DISPOSITION_RETURN_EXCHANGE: true,
    DISPOSITION_QUARANTINE: true,
    DISPOSITION_CONDITIONAL: true,
    VOID_SIGNED: true,
    REPORT_VIEW: true,
  },
  SITE_COMMANDER: {
    ...fill(false),
    VIEW: true,
    DOCUMENT_SIGN: true,
    SITE_STATUS_UPDATE: true,
    DISPOSITION_RETURN_EXCHANGE: true,
    DEFECT_CREATE: true,
    DEFECT_ASSIGN: true,
    DEFECT_FIX_UPDATE: true,
    DEFECT_VOID: true,
    VOID_SIGNED: true,
    REPORT_VIEW: true,
    UPLOAD: true,
  },
  DOCUMENT_CONTROL: {
    ...fill(false),
    VIEW: true,
    DOCUMENT_EDIT: true,
    DOCUMENT_SIGN: true,
    INSPECTION_CREATE: true,
    CHECKLIST_FILL: true,
    INSPECTION_CONCLUDE: true,
    SITE_STATUS_UPDATE: true,
    DISPOSITION_QUARANTINE: true,
    DEFECT_CREATE: true,
    DEFECT_ASSIGN: true,
    DEFECT_FIX_UPDATE: true,
    DEFECT_RECHECK_CLOSE: true,
    DEFECT_VOID: 'lead',
    CONFIG_CATALOG: 'lead',
    PROJECT_STRUCTURE: true,
    DELETE_UNSIGNED: 'own',
    REPORT_VIEW: true,
    UPLOAD: true,
  },
  SITE_SUPERVISOR: {
    ...fill(false),
    VIEW: true,
    CHECKLIST_FILL: true,
    SITE_STATUS_UPDATE: true,
    DEFECT_CREATE: true,
    DEFECT_FIX_UPDATE: true,
    DELETE_UNSIGNED: 'own',
    REPORT_VIEW: true,
    UPLOAD: true,
  },
};

export const ROLE_LABELS: Record<ProjectRole, string> = {
  ADMIN: 'Admin',
  PROJECT_DIRECTOR: 'Giám đốc dự án',
  SITE_COMMANDER: 'Chỉ huy trưởng',
  DOCUMENT_CONTROL: 'Bộ phận hồ sơ',
  SITE_SUPERVISOR: 'Giám sát hiện trường',
};

export interface MemberCtx {
  role: ProjectRole;
  isLead: boolean;
  permissionOverrides: unknown;
}

/** Quyền hiệu lực của một thành viên cho một hành động. */
export function grantFor(member: MemberCtx | null, isSystemAdmin: boolean, action: Action): Grant {
  if (isSystemAdmin) return true;
  if (!member) return false;
  const overrides = (member.permissionOverrides ?? {}) as Partial<Record<Action, Grant>>;
  let g: Grant = overrides[action] ?? DEFAULT_MATRIX[member.role][action];
  if (g === 'lead') g = member.isLead;
  return g;
}

/** Kiểm tra quyền. Với quyền 'own', truyền ownerId của bản ghi để so sánh. */
export function can(
  member: MemberCtx | null,
  isSystemAdmin: boolean,
  userId: string,
  action: Action,
  ownerId?: string | null,
): boolean {
  const g = grantFor(member, isSystemAdmin, action);
  if (g === 'own') return ownerId != null && ownerId === userId;
  return g === true;
}

export function effectivePermissions(member: MemberCtx | null, isSystemAdmin: boolean): Record<Action, Grant> {
  return Object.fromEntries(ACTIONS.map((a) => [a, grantFor(member, isSystemAdmin, a)])) as Record<Action, Grant>;
}
