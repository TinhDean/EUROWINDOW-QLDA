import { Router, type Request } from 'express';
import { z } from 'zod';
import { CategoryType, type Category } from '@prisma/client';
import { prisma } from '../db.js';
import { logActivity } from '../lib/audit.js';
import { optionalString, param, q } from '../lib/http.js';
import { conflict, forbidden, notFound } from '../lib/errors.js';
import { grantFor } from '../lib/permissions.js';

export const categoriesRouter = Router();

/** Danh mục dùng chung: Admin hoặc trưởng bộ phận hồ sơ (quyền CONFIG_CATALOG ở ít nhất một dự án). */
async function requireCatalogPermission(req: Request) {
  if (req.user!.isAdmin) return;
  const members = await prisma.projectMember.findMany({ where: { userId: req.user!.id, active: true } });
  if (!members.some((m) => grantFor(m, false, 'CONFIG_CATALOG') === true)) throw forbidden();
}

/** Số bản ghi đang dùng mục danh mục. Mục đã dùng chỉ được ngừng sử dụng, không được xoá. */
export async function categoryUsage(cat: Category): Promise<number> {
  switch (cat.type) {
    case 'WORK_ITEM':
      return (
        (await prisma.productType.count({ where: { workItemId: cat.id } })) +
        (await prisma.document.count({ where: { workItemId: cat.id } })) +
        (await prisma.checklistTemplate.count({ where: { workItemId: cat.id } }))
      );
    case 'WORK_TYPE':
      return prisma.installationInspection.count({ where: { workTypeId: cat.id } });
    case 'DOCUMENT_TYPE':
      return prisma.document.count({ where: { typeId: cat.id } });
    case 'MATERIAL_TYPE':
      return (await prisma.documentScope.count({ where: { materialTypeId: cat.id } })) + (await prisma.materialInspectionLine.count({ where: { materialTypeId: cat.id } }));
    case 'DEFECT_TYPE':
      return prisma.defect.count({ where: { typeId: cat.id } });
    case 'DEFECT_SEVERITY':
      return prisma.defect.count({ where: { severityId: cat.id } });
    case 'UNIT':
      return prisma.materialInspectionLine.count({ where: { unitId: cat.id } });
    default:
      // Các phân hệ sau (hồ sơ, vật tư, lỗi...) bổ sung kiểm tra tại đây
      return 0;
  }
}

categoriesRouter.get('/', async (req, res) => {
  const type = q(req, 'type');
  const activeOnly = q(req, 'active') === 'true';
  const items = await prisma.category.findMany({
    where: { ...(type ? { type: type as CategoryType } : {}), ...(activeOnly ? { active: true } : {}) },
    orderBy: [{ type: 'asc' }, { sortOrder: 'asc' }, { name: 'asc' }],
  });
  res.json({ items });
});

const schema = z.object({
  type: z.nativeEnum(CategoryType),
  code: z.string().trim().min(1, 'Nhập mã').max(40).transform((s) => s.toUpperCase()),
  name: z.string().trim().min(1, 'Nhập tên'),
  groupName: optionalString,
  sortOrder: z.number().int().optional(),
  active: z.boolean().optional(),
});

categoriesRouter.post('/', async (req, res) => {
  await requireCatalogPermission(req);
  const data = schema.parse(req.body);
  const cat = await prisma.category.create({ data: { ...data, createdById: req.user!.id, updatedById: req.user!.id } });
  await logActivity(req, { action: 'CREATE', entityType: 'category', entityId: cat.id, summary: `Thêm danh mục ${cat.type}: ${cat.name}`, after: data });
  res.status(201).json(cat);
});

categoriesRouter.put('/:id', async (req, res) => {
  await requireCatalogPermission(req);
  const id = param(req, 'id');
  const data = schema.omit({ type: true }).partial().parse(req.body);
  const before = await prisma.category.findUnique({ where: { id } });
  if (!before) throw notFound();
  if (data.code && data.code !== before.code && (await categoryUsage(before)) > 0) {
    throw conflict('Mục đã được sử dụng, không được đổi mã');
  }
  const cat = await prisma.category.update({ where: { id }, data: { ...data, updatedById: req.user!.id } });
  await logActivity(req, {
    action: 'UPDATE',
    entityType: 'category',
    entityId: id,
    summary: data.active === false ? `Ngừng sử dụng danh mục ${cat.name}` : `Cập nhật danh mục ${cat.name}`,
    before,
    after: data,
  });
  res.json(cat);
});

categoriesRouter.delete('/:id', async (req, res) => {
  await requireCatalogPermission(req);
  const id = param(req, 'id');
  const before = await prisma.category.findUnique({ where: { id } });
  if (!before) throw notFound();
  const used = await categoryUsage(before);
  if (used > 0) throw conflict(`Mục đang được ${used} bản ghi sử dụng, chỉ được ngừng sử dụng`);
  await prisma.category.delete({ where: { id } });
  await logActivity(req, { action: 'DELETE', entityType: 'category', entityId: id, summary: `Xoá danh mục ${before.name}`, before });
  res.json({ ok: true });
});
