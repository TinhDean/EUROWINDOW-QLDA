import { Router } from 'express';
import { z } from 'zod';
import { ConstructionStatus, PositionSignStatus, QualityStatus, SiteStatus, type Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { requirePerm } from '../middleware/auth.js';
import { logActivity, recordStatusChange } from '../lib/audit.js';
import { optionalString, pagination, param, q } from '../lib/http.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { buildPositionCode } from '../lib/positionCode.js';
import { PROGRESS_WHERE, type ProgressKey } from '../lib/progress.js';

export const positionsRouter = Router({ mergeParams: true });

export const positionInclude = {
  block: { select: { id: true, code: true, name: true } },
  floor: { select: { id: true, code: true, name: true } },
  area: { select: { id: true, code: true, name: true } },
  productType: { select: { id: true, code: true, workItem: { select: { id: true, code: true, name: true } } } },
} satisfies Prisma.ProductPositionInclude;

/** Vị trí đã có dữ liệu nghiệp vụ (trạng thái khác mặc định, ảnh, lịch sử) thì không được xoá cứng / hoàn tác nhập. */
export async function positionsWithData(ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const [changed, attachments, history] = await Promise.all([
    prisma.productPosition.findMany({
      where: {
        id: { in: ids },
        OR: [
          { siteStatus: { not: 'NOT_READY' } },
          { constructionStatus: { not: 'NO_SITE' } },
          { qualityStatus: { not: 'NOT_INSPECTED' } },
          { signStatus: { not: 'NOT_CREATED' } },
        ],
      },
      select: { id: true },
    }),
    prisma.attachment.findMany({ where: { entityType: 'position', entityId: { in: ids } }, select: { entityId: true }, distinct: ['entityId'] }),
    prisma.approvalHistory.findMany({ where: { entityType: 'position', entityId: { in: ids } }, select: { entityId: true }, distinct: ['entityId'] }),
  ]);
  return new Set([...changed.map((c) => c.id), ...attachments.map((a) => a.entityId!), ...history.map((h) => h.entityId)]);
}

export function buildWhere(req: Parameters<Parameters<typeof positionsRouter.get>[1]>[0]): Prisma.ProductPositionWhereInput {
  const projectId = req.ctx!.project.id;
  const search = q(req, 'search');
  const workItemId = q(req, 'workItemId');
  const s = (k: string) => q(req, k);
  return {
    projectId,
    voidedAt: null,
    ...(s('blockId') ? { blockId: s('blockId') } : {}),
    ...(s('floorId') ? { floorId: s('floorId') } : {}),
    ...(s('areaId') ? { areaId: s('areaId') } : {}),
    ...(s('productTypeId') ? { productTypeId: s('productTypeId') } : {}),
    ...(workItemId ? { productType: { workItemId } } : {}),
    ...(s('siteStatus') ? { siteStatus: s('siteStatus') as SiteStatus } : {}),
    ...(s('constructionStatus') ? { constructionStatus: s('constructionStatus') as ConstructionStatus } : {}),
    ...(s('qualityStatus') ? { qualityStatus: s('qualityStatus') as QualityStatus } : {}),
    ...(s('signStatus') ? { signStatus: s('signStatus') as PositionSignStatus } : {}),
    ...(s('completed') === 'true' ? { constructionStatus: 'INSTALLED', qualityStatus: 'SUPERVISOR_PASSED', signStatus: 'SIGNED_ALL' } : {}),
    ...(s('importId') ? { importId: s('importId') } : {}),
    ...(s('progress') && s('progress')! in PROGRESS_WHERE ? { AND: [PROGRESS_WHERE[s('progress') as ProgressKey]] } : {}),
    ...(search
      ? {
          OR: [
            { code: { contains: search, mode: 'insensitive' } },
            { axis: { contains: search, mode: 'insensitive' } },
            { productType: { code: { contains: search, mode: 'insensitive' } } },
            { note: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
}

positionsRouter.get('/positions', async (req, res) => {
  const { skip, take, page, pageSize } = pagination(req);
  const where = buildWhere(req);
  const [items, total] = await Promise.all([
    prisma.productPosition.findMany({
      where,
      include: positionInclude,
      orderBy: [
        { block: { sortOrder: 'asc' } },
        { block: { code: 'asc' } },
        { floor: { sortOrder: 'asc' } },
        { floor: { code: 'asc' } },
        { area: { sortOrder: 'asc' } },
        { area: { code: 'asc' } },
        { code: 'asc' },
      ],
      skip,
      take,
    }),
    prisma.productPosition.count({ where }),
  ]);
  res.json({ items, total, page, pageSize });
});

positionsRouter.get('/positions/:id', async (req, res) => {
  const position = await prisma.productPosition.findFirst({
    where: { id: param(req, 'id'), projectId: req.ctx!.project.id },
    include: { ...positionInclude, import: { select: { id: true, fileName: true, createdAt: true } } },
  });
  if (!position) throw notFound('Không tìm thấy vị trí');
  const history = await prisma.approvalHistory.findMany({
    where: { entityType: 'position', entityId: position.id },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ position, history });
});

const createSchema = z.object({
  areaId: z.string().uuid('Chọn khu vực'),
  productTypeId: z.string().uuid('Chọn mã sản phẩm'),
  axis: optionalString,
  seq: z.number().int().min(1).optional(),
  code: optionalString, // để trống: sinh theo quy tắc dự án
  designSize: optionalString,
  drawingRef: optionalString,
  note: optionalString,
});

positionsRouter.post('/positions', requirePerm('PROJECT_STRUCTURE'), async (req, res) => {
  const data = createSchema.parse(req.body);
  const project = req.ctx!.project;
  const area = await prisma.area.findFirst({ where: { id: data.areaId, projectId: project.id }, include: { floor: true, block: true } });
  if (!area) throw badRequest('Khu vực không thuộc dự án');
  const pt = await prisma.productType.findFirst({ where: { id: data.productTypeId, projectId: project.id, voidedAt: null } });
  if (!pt) throw badRequest('Mã sản phẩm không thuộc dự án');
  let seq = data.seq;
  if (!seq) {
    const max = await prisma.productPosition.aggregate({ where: { areaId: area.id, productTypeId: pt.id }, _max: { seq: true } });
    seq = (max._max.seq ?? 0) + 1;
  }
  const code =
    data.code?.toUpperCase() ??
    buildPositionCode(project.positionCodeRule, { block: area.block.code, floor: area.floor.code, area: area.code, axis: data.axis, product: pt.code, seq });
  const exists = await prisma.productPosition.findUnique({ where: { projectId_code: { projectId: project.id, code } } });
  if (exists) throw conflict(`Mã vị trí ${code} đã tồn tại`);
  const position = await prisma.productPosition.create({
    data: {
      projectId: project.id,
      code,
      blockId: area.blockId,
      floorId: area.floorId,
      areaId: area.id,
      productTypeId: pt.id,
      axis: data.axis ?? area.axis,
      seq,
      designSize: data.designSize,
      drawingRef: data.drawingRef,
      note: data.note,
      createdById: req.user!.id,
      updatedById: req.user!.id,
    },
    include: positionInclude,
  });
  await logActivity(req, { action: 'CREATE', entityType: 'position', entityId: position.id, summary: `Tạo vị trí ${code}`, after: data });
  res.status(201).json(position);
});

const updateSchema = z.object({
  axis: optionalString,
  designSize: optionalString,
  drawingRef: optionalString,
  note: optionalString,
});

positionsRouter.put('/positions/:id', requirePerm('PROJECT_STRUCTURE'), async (req, res) => {
  const id = param(req, 'id');
  const data = updateSchema.parse(req.body);
  const before = await prisma.productPosition.findFirst({ where: { id, projectId: req.ctx!.project.id, voidedAt: null } });
  if (!before) throw notFound();
  const position = await prisma.productPosition.update({ where: { id }, data: { ...data, updatedById: req.user!.id }, include: positionInclude });
  await logActivity(req, { action: 'UPDATE', entityType: 'position', entityId: id, summary: `Cập nhật vị trí ${position.code}`, before, after: data });
  res.json(position);
});

// Xoá: chỉ khi vị trí chưa có dữ liệu nghiệp vụ; đã có dữ liệu thì phải huỷ (có lý do).
positionsRouter.delete('/positions/:id', async (req, res) => {
  const id = param(req, 'id');
  const ctx = req.ctx!;
  const before = await prisma.productPosition.findFirst({ where: { id, projectId: ctx.project.id, voidedAt: null } });
  if (!before) throw notFound();
  if (!ctx.can('PROJECT_STRUCTURE') && !ctx.can('DELETE_UNSIGNED', before.createdById)) throw forbidden();
  const withData = await positionsWithData([id]);
  if (withData.has(id)) throw conflict('Vị trí đã có dữ liệu nghiệm thu/lịch sử, chỉ được huỷ có lý do');
  await prisma.productPosition.delete({ where: { id } });
  await logActivity(req, { action: 'DELETE', entityType: 'position', entityId: id, summary: `Xoá vị trí ${before.code}`, before });
  res.json({ ok: true });
});

positionsRouter.post('/positions/:id/void', requirePerm('VOID_SIGNED'), async (req, res) => {
  const id = param(req, 'id');
  const { reason } = z.object({ reason: z.string().trim().min(3, 'Nhập lý do huỷ') }).parse(req.body);
  const before = await prisma.productPosition.findFirst({ where: { id, projectId: req.ctx!.project.id, voidedAt: null } });
  if (!before) throw notFound();
  const position = await prisma.productPosition.update({ where: { id }, data: { voidedAt: new Date(), voidReason: reason, updatedById: req.user!.id } });
  await logActivity(req, { action: 'VOID', entityType: 'position', entityId: id, summary: `Huỷ vị trí ${before.code}: ${reason}` });
  res.json(position);
});

/**
 * Cập nhật trạng thái mặt bằng / thi công. Giai đoạn 4 bổ sung quy tắc chuyển đổi đầy đủ;
 * mọi thay đổi đều ghi lịch sử (ai, vai trò, từ → sang).
 */
const statusSchema = z.discriminatedUnion('field', [
  z.object({ field: z.literal('siteStatus'), to: z.nativeEnum(SiteStatus), note: optionalString }),
  z.object({ field: z.literal('constructionStatus'), to: z.nativeEnum(ConstructionStatus), note: optionalString }),
]);

/** Trạng thái mặt bằng kéo theo trạng thái thi công tương ứng (khi thi công chưa bắt đầu). */
const SITE_TO_CONSTRUCTION: Partial<Record<SiteStatus, ConstructionStatus>> = {
  NOT_READY: 'NO_SITE',
  READY: 'SITE_READY',
  OBSTRUCTED: 'OBSTRUCTED',
  QUALIFIED: 'QUALIFIED',
};
const PRE_CONSTRUCTION: ConstructionStatus[] = ['NO_SITE', 'SITE_READY', 'OBSTRUCTED', 'QUALIFIED'];

positionsRouter.post('/positions/:id/status', requirePerm('SITE_STATUS_UPDATE'), async (req, res) => {
  const id = param(req, 'id');
  const body = statusSchema.parse(req.body);
  const projectId = req.ctx!.project.id;
  const before = await prisma.productPosition.findFirst({ where: { id, projectId, voidedAt: null } });
  if (!before) throw notFound();
  const from = before[body.field];
  if (from === body.to) throw badRequest('Trạng thái không thay đổi');
  if (before.qualityStatus !== 'NOT_INSPECTED') {
    throw badRequest('Vị trí đã vào nghiệm thu chất lượng — không đổi trạng thái mặt bằng / thi công (dùng sửa nhầm nếu ghi nhận sai)');
  }
  if (body.field === 'constructionStatus' && ['IN_PROGRESS', 'INSTALLED'].includes(body.to) && before.siteStatus !== 'QUALIFIED') {
    throw badRequest('Vị trí chưa Đạt điều kiện thi công (trạng thái mặt bằng)');
  }
  const data: Prisma.ProductPositionUpdateInput = { [body.field]: body.to, updatedById: req.user!.id };
  const extra: { field: string; from: string; to: string }[] = [];
  if (body.field === 'siteStatus' && PRE_CONSTRUCTION.includes(before.constructionStatus)) {
    const c = SITE_TO_CONSTRUCTION[body.to];
    if (c && c !== before.constructionStatus) {
      data.constructionStatus = c;
      extra.push({ field: 'constructionStatus', from: before.constructionStatus, to: c });
    }
  }
  const position = await prisma.$transaction(async (tx) => {
    const updated = await tx.productPosition.update({ where: { id }, data, include: positionInclude });
    await recordStatusChange(req, { projectId, entityType: 'position', entityId: id, field: body.field, from, to: body.to, note: body.note }, tx);
    for (const e of extra) await recordStatusChange(req, { projectId, entityType: 'position', entityId: id, ...e, note: 'Tự cập nhật theo trạng thái mặt bằng' }, tx);
    await logActivity(req, { action: 'STATUS', entityType: 'position', entityId: id, summary: `${before.code}: ${body.field} ${from} → ${body.to}`, before: { [body.field]: from }, after: { [body.field]: body.to } }, tx);
    return updated;
  });
  res.json(position);
});
