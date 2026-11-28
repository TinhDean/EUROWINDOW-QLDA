import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requirePerm } from '../middleware/auth.js';
import { logActivity } from '../lib/audit.js';
import { optionalString, param } from '../lib/http.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { normalizeFloorCode } from '../lib/positionCode.js';

export const structureRouter = Router({ mergeParams: true });

const code = z
  .string()
  .trim()
  .min(1, 'Nhập mã')
  .max(30)
  .transform((s) => s.toUpperCase());

// Cây dự án kèm số vị trí từng nút
structureRouter.get('/tree', async (req, res) => {
  const projectId = req.ctx!.project.id;
  const [blocks, floors, areas, counts] = await Promise.all([
    prisma.block.findMany({ where: { projectId }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] }),
    prisma.floor.findMany({ where: { projectId }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] }),
    prisma.area.findMany({ where: { projectId }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] }),
    prisma.productPosition.groupBy({ by: ['areaId'], where: { projectId, voidedAt: null }, _count: true }),
  ]);
  const areaCount = new Map(counts.map((c) => [c.areaId, c._count]));
  const tree = blocks.map((b) => {
    const bFloors = floors
      .filter((f) => f.blockId === b.id)
      .map((f) => {
        const fAreas = areas.filter((a) => a.floorId === f.id).map((a) => ({ ...a, positionCount: areaCount.get(a.id) ?? 0 }));
        return { ...f, areas: fAreas, positionCount: fAreas.reduce((s, a) => s + a.positionCount, 0) };
      });
    return { ...b, floors: bFloors, positionCount: bFloors.reduce((s, f) => s + f.positionCount, 0) };
  });
  res.json({ tree });
});

// ───── Block ─────
const blockSchema = z.object({ code, name: z.string().trim().min(1, 'Nhập tên'), sortOrder: z.number().int().optional() });

structureRouter.post('/blocks', requirePerm('PROJECT_STRUCTURE'), async (req, res) => {
  const data = blockSchema.parse(req.body);
  const block = await prisma.block.create({ data: { ...data, projectId: req.ctx!.project.id, createdById: req.user!.id, updatedById: req.user!.id } });
  await logActivity(req, { action: 'CREATE', entityType: 'block', entityId: block.id, summary: `Tạo Block ${block.code}`, after: data });
  res.status(201).json(block);
});

structureRouter.put('/blocks/:id', requirePerm('PROJECT_STRUCTURE'), async (req, res) => {
  const id = param(req, 'id');
  const data = blockSchema.partial().parse(req.body);
  const before = await prisma.block.findFirst({ where: { id, projectId: req.ctx!.project.id } });
  if (!before) throw notFound();
  const block = await prisma.block.update({ where: { id }, data: { ...data, updatedById: req.user!.id } });
  await logActivity(req, { action: 'UPDATE', entityType: 'block', entityId: id, summary: `Cập nhật Block ${block.code}`, before, after: data });
  res.json(block);
});

structureRouter.delete('/blocks/:id', requirePerm('PROJECT_STRUCTURE'), async (req, res) => {
  const id = param(req, 'id');
  const before = await prisma.block.findFirst({ where: { id, projectId: req.ctx!.project.id }, include: { _count: { select: { floors: true } } } });
  if (!before) throw notFound();
  if (before._count.floors > 0) throw conflict('Block còn tầng, hãy xoá tầng trước');
  await prisma.block.delete({ where: { id } });
  await logActivity(req, { action: 'DELETE', entityType: 'block', entityId: id, summary: `Xoá Block ${before.code}`, before });
  res.json({ ok: true });
});

// ───── Tầng ─────
const floorSchema = z.object({
  blockId: z.string().uuid(),
  code: z.string().trim().min(1, 'Nhập mã').transform(normalizeFloorCode),
  name: z.string().trim().min(1, 'Nhập tên'),
  sortOrder: z.number().int().optional(),
});

structureRouter.post('/floors', requirePerm('PROJECT_STRUCTURE'), async (req, res) => {
  const data = floorSchema.parse(req.body);
  const projectId = req.ctx!.project.id;
  const block = await prisma.block.findFirst({ where: { id: data.blockId, projectId } });
  if (!block) throw badRequest('Block không thuộc dự án');
  const floor = await prisma.floor.create({ data: { ...data, projectId, createdById: req.user!.id, updatedById: req.user!.id } });
  await logActivity(req, { action: 'CREATE', entityType: 'floor', entityId: floor.id, summary: `Tạo tầng ${block.code}/${floor.code}`, after: data });
  res.status(201).json(floor);
});

structureRouter.put('/floors/:id', requirePerm('PROJECT_STRUCTURE'), async (req, res) => {
  const id = param(req, 'id');
  const data = floorSchema.omit({ blockId: true }).partial().parse(req.body);
  const before = await prisma.floor.findFirst({ where: { id, projectId: req.ctx!.project.id } });
  if (!before) throw notFound();
  const floor = await prisma.floor.update({ where: { id }, data: { ...data, updatedById: req.user!.id } });
  await logActivity(req, { action: 'UPDATE', entityType: 'floor', entityId: id, summary: `Cập nhật tầng ${floor.code}`, before, after: data });
  res.json(floor);
});

structureRouter.delete('/floors/:id', requirePerm('PROJECT_STRUCTURE'), async (req, res) => {
  const id = param(req, 'id');
  const before = await prisma.floor.findFirst({ where: { id, projectId: req.ctx!.project.id }, include: { _count: { select: { areas: true } } } });
  if (!before) throw notFound();
  if (before._count.areas > 0) throw conflict('Tầng còn khu vực, hãy xoá khu vực trước');
  await prisma.floor.delete({ where: { id } });
  await logActivity(req, { action: 'DELETE', entityType: 'floor', entityId: id, summary: `Xoá tầng ${before.code}`, before });
  res.json({ ok: true });
});

// ───── Khu vực ─────
const areaSchema = z.object({
  floorId: z.string().uuid(),
  code,
  name: z.string().trim().min(1, 'Nhập tên'),
  axis: optionalString,
  sortOrder: z.number().int().optional(),
});

structureRouter.post('/areas', requirePerm('PROJECT_STRUCTURE'), async (req, res) => {
  const data = areaSchema.parse(req.body);
  const projectId = req.ctx!.project.id;
  const floor = await prisma.floor.findFirst({ where: { id: data.floorId, projectId } });
  if (!floor) throw badRequest('Tầng không thuộc dự án');
  const area = await prisma.area.create({ data: { ...data, blockId: floor.blockId, projectId, createdById: req.user!.id, updatedById: req.user!.id } });
  await logActivity(req, { action: 'CREATE', entityType: 'area', entityId: area.id, summary: `Tạo khu vực ${area.code}`, after: data });
  res.status(201).json(area);
});

structureRouter.put('/areas/:id', requirePerm('PROJECT_STRUCTURE'), async (req, res) => {
  const id = param(req, 'id');
  const data = areaSchema.omit({ floorId: true }).partial().parse(req.body);
  const before = await prisma.area.findFirst({ where: { id, projectId: req.ctx!.project.id } });
  if (!before) throw notFound();
  const area = await prisma.area.update({ where: { id }, data: { ...data, updatedById: req.user!.id } });
  await logActivity(req, { action: 'UPDATE', entityType: 'area', entityId: id, summary: `Cập nhật khu vực ${area.code}`, before, after: data });
  res.json(area);
});

structureRouter.delete('/areas/:id', requirePerm('PROJECT_STRUCTURE'), async (req, res) => {
  const id = param(req, 'id');
  const before = await prisma.area.findFirst({ where: { id, projectId: req.ctx!.project.id }, include: { _count: { select: { positions: true } } } });
  if (!before) throw notFound();
  if (before._count.positions > 0) throw conflict('Khu vực còn vị trí sản phẩm, không thể xoá');
  await prisma.area.delete({ where: { id } });
  await logActivity(req, { action: 'DELETE', entityType: 'area', entityId: id, summary: `Xoá khu vực ${before.code}`, before });
  res.json({ ok: true });
});

// ───── Mã sản phẩm ─────
structureRouter.get('/product-types', async (req, res) => {
  const items = await prisma.productType.findMany({
    where: { projectId: req.ctx!.project.id, voidedAt: null },
    include: { workItem: { select: { id: true, code: true, name: true } }, _count: { select: { positions: { where: { voidedAt: null } } } } },
    orderBy: { code: 'asc' },
  });
  res.json({ items });
});

const productTypeSchema = z.object({ code, workItemId: z.string().uuid('Chọn hạng mục'), description: optionalString });

async function checkWorkItem(id: string) {
  const c = await prisma.category.findUnique({ where: { id } });
  if (!c || c.type !== 'WORK_ITEM') throw badRequest('Hạng mục không hợp lệ');
  if (!c.active) throw badRequest('Hạng mục đã ngừng sử dụng');
}

structureRouter.post('/product-types', requirePerm('PROJECT_STRUCTURE'), async (req, res) => {
  const data = productTypeSchema.parse(req.body);
  await checkWorkItem(data.workItemId);
  const pt = await prisma.productType.create({ data: { ...data, projectId: req.ctx!.project.id, createdById: req.user!.id, updatedById: req.user!.id } });
  await logActivity(req, { action: 'CREATE', entityType: 'product_type', entityId: pt.id, summary: `Tạo mã sản phẩm ${pt.code}`, after: data });
  res.status(201).json(pt);
});

structureRouter.put('/product-types/:id', requirePerm('PROJECT_STRUCTURE'), async (req, res) => {
  const id = param(req, 'id');
  const data = productTypeSchema.partial().parse(req.body);
  if (data.workItemId) await checkWorkItem(data.workItemId);
  const before = await prisma.productType.findFirst({ where: { id, projectId: req.ctx!.project.id } });
  if (!before) throw notFound();
  const pt = await prisma.productType.update({ where: { id }, data: { ...data, updatedById: req.user!.id } });
  await logActivity(req, { action: 'UPDATE', entityType: 'product_type', entityId: id, summary: `Cập nhật mã sản phẩm ${pt.code}`, before, after: data });
  res.json(pt);
});

structureRouter.delete('/product-types/:id', requirePerm('PROJECT_STRUCTURE'), async (req, res) => {
  const id = param(req, 'id');
  const before = await prisma.productType.findFirst({ where: { id, projectId: req.ctx!.project.id }, include: { _count: { select: { positions: true } } } });
  if (!before) throw notFound();
  if (before._count.positions > 0) throw conflict('Mã sản phẩm đang được dùng cho vị trí, không thể xoá');
  await prisma.productType.delete({ where: { id } });
  await logActivity(req, { action: 'DELETE', entityType: 'product_type', entityId: id, summary: `Xoá mã sản phẩm ${before.code}`, before });
  res.json({ ok: true });
});
