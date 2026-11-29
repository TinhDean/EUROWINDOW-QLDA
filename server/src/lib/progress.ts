import type { ConstructionStatus, PositionSignStatus, Prisma, QualityStatus, SiteStatus } from '@prisma/client';

/**
 * Nhóm tiến độ tổng hợp của một vị trí — dùng cho Dashboard, ma trận Block × tầng, ma trận vị trí.
 * Tính từ ba nhóm trạng thái (không lưu thành trường riêng, mục 6.7).
 *
 * MỖI NHÓM CÓ ĐÚNG MỘT ĐIỀU KIỆN LỌC (PROGRESS_WHERE) — Dashboard đếm bằng điều kiện này và danh sách
 * khi bấm vào cũng lọc bằng chính điều kiện này, nên số liệu luôn khớp (điều kiện hoàn thành giai đoạn 6).
 * Các nhóm loại trừ nhau và phủ hết mọi vị trí (đã kiểm chứng trong kiểm thử).
 */
export const PROGRESS_KEYS = ['NOT_READY', 'BLOCKED', 'PREPARING', 'INSTALLED', 'FIXING', 'ACCEPTING', 'COMPLETED'] as const;
export type ProgressKey = (typeof PROGRESS_KEYS)[number];

export const PROGRESS_LABEL: Record<ProgressKey, string> = {
  NOT_READY: 'Chưa có mặt bằng',
  BLOCKED: 'Vướng / chờ xử lý mặt bằng',
  PREPARING: 'Có mặt bằng / đang thi công',
  INSTALLED: 'Đã lắp – chờ nghiệm thu',
  FIXING: 'Không đạt / đang khắc phục',
  ACCEPTING: 'Đạt nội bộ / đang nghiệm thu TVGS',
  COMPLETED: 'Hoàn thành',
};

const FIX_QUALITY: QualityStatus[] = ['FAILED_NEEDS_FIX', 'FIXED_AWAITING_RECHECK', 'SUPERVISOR_REQUESTED_FIX'];
const ACCEPT_QUALITY: QualityStatus[] = ['INTERNAL_PASSED', 'SUBMITTED_TO_SUPERVISOR', 'SUPERVISOR_PASSED'];
const BLOCKED_SITE: SiteStatus[] = ['OBSTRUCTED', 'PENDING'];
const completedWhere: Prisma.ProductPositionWhereInput = { constructionStatus: 'INSTALLED', qualityStatus: 'SUPERVISOR_PASSED', signStatus: 'SIGNED_ALL' };

export const PROGRESS_WHERE: Record<ProgressKey, Prisma.ProductPositionWhereInput> = {
  COMPLETED: completedWhere,
  // Đạt nội bộ / đã trình / đạt TVGS nhưng chưa ký đủ các bên
  ACCEPTING: { qualityStatus: { in: ACCEPT_QUALITY }, NOT: completedWhere },
  FIXING: { qualityStatus: { in: FIX_QUALITY } },
  // Đã lắp chưa kiểm tra, hoặc đang chờ nghiệm thu nội bộ
  INSTALLED: { OR: [{ qualityStatus: 'AWAITING_INTERNAL' }, { qualityStatus: 'NOT_INSPECTED', constructionStatus: 'INSTALLED' }] },
  // Chưa vào nghiệm thu; mặt bằng có vấn đề
  BLOCKED: { qualityStatus: 'NOT_INSPECTED', constructionStatus: { not: 'INSTALLED' }, siteStatus: { in: BLOCKED_SITE } },
  // Chưa vào nghiệm thu; đã có mặt bằng / đạt điều kiện / đang thi công
  PREPARING: { qualityStatus: 'NOT_INSPECTED', constructionStatus: { not: 'INSTALLED' }, siteStatus: { in: ['READY', 'QUALIFIED'] } },
  NOT_READY: { qualityStatus: 'NOT_INSPECTED', constructionStatus: { not: 'INSTALLED' }, siteStatus: 'NOT_READY' },
};

/** Phân nhóm một vị trí trong bộ nhớ — cùng logic với PROGRESS_WHERE. */
export function progressOf(p: { siteStatus: SiteStatus; constructionStatus: ConstructionStatus; qualityStatus: QualityStatus; signStatus: PositionSignStatus }): ProgressKey {
  if (p.constructionStatus === 'INSTALLED' && p.qualityStatus === 'SUPERVISOR_PASSED' && p.signStatus === 'SIGNED_ALL') return 'COMPLETED';
  if (ACCEPT_QUALITY.includes(p.qualityStatus)) return 'ACCEPTING';
  if (FIX_QUALITY.includes(p.qualityStatus)) return 'FIXING';
  if (p.qualityStatus === 'AWAITING_INTERNAL' || p.constructionStatus === 'INSTALLED') return 'INSTALLED';
  if (BLOCKED_SITE.includes(p.siteStatus)) return 'BLOCKED';
  if (p.siteStatus === 'NOT_READY') return 'NOT_READY';
  return 'PREPARING';
}

/**
 * Bộ lọc dùng chung của Dashboard / báo cáo: dự án, Block, tầng, hạng mục, khoảng ngày.
 * Trả về điều kiện cho vị trí; khoảng ngày áp cho các bản ghi có ngày (phiếu, lỗi, hồ sơ).
 */
export interface ReportFilter {
  blockId?: string;
  floorId?: string;
  workItemId?: string;
  from?: Date;
  to?: Date;
}

export function positionScope(projectId: string, f: ReportFilter): Prisma.ProductPositionWhereInput {
  return {
    projectId,
    voidedAt: null,
    ...(f.blockId ? { blockId: f.blockId } : {}),
    ...(f.floorId ? { floorId: f.floorId } : {}),
    ...(f.workItemId ? { productType: { workItemId: f.workItemId } } : {}),
  };
}

export function dateRange(f: ReportFilter) {
  if (!f.from && !f.to) return undefined;
  return { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) };
}

export function parseReportFilter(query: Record<string, unknown>): ReportFilter {
  const s = (k: string) => (typeof query[k] === 'string' && (query[k] as string).trim() ? (query[k] as string).trim() : undefined);
  const from = s('from');
  const to = s('to');
  return {
    blockId: s('blockId'),
    floorId: s('floorId'),
    workItemId: s('workItemId'),
    from: from ? new Date(from) : undefined,
    to: to ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(to) ? `${to}T23:59:59.999` : to) : undefined,
  };
}
