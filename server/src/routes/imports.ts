import { Router, type Request } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requirePerm } from '../middleware/auth.js';
import { logActivity } from '../lib/audit.js';
import { param } from '../lib/http.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { IMPORT_COLUMNS, MAX_ROWS, floorNameFromCode, validateRows, type RawRow } from '../lib/positionImport.js';
import { positionsWithData } from './positions.js';

/**
 * Nhập danh sách vị trí TRỰC TIẾP TRÊN WEB (không tải file Excel lên):
 *   gõ / dán các dòng vào bảng → Kiểm tra (xem trước) → Xác nhận → có thể Hoàn tác.
 */
export const importsRouter = Router({ mergeParams: true });

const cell = z.union([z.string().max(200), z.number(), z.null()]).optional();
const rowSchema = z.object(Object.fromEntries(IMPORT_COLUMNS.map((c) => [c.key, cell])) as Record<(typeof IMPORT_COLUMNS)[number]['key'], typeof cell>);
const rowsSchema = z.array(rowSchema).min(1, 'Nhập ít nhất một dòng').max(MAX_ROWS);

async function check(req: Request, rows: RawRow[]) {
  const project = req.ctx!.project;
  try {
    return await validateRows(project.id, project.positionCodeRule, rows);
  } catch (e) {
    throw badRequest((e as Error).message);
  }
}

importsRouter.get('/imports', async (req, res) => {
  const items = await prisma.positionImport.findMany({ where: { projectId: req.ctx!.project.id }, orderBy: { createdAt: 'desc' }, take: 100 });
  const userIds = [...new Set(items.flatMap((i) => [i.createdById, i.undoneById]).filter(Boolean))] as string[];
  const users = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } });
  const name = new Map(users.map((u) => [u.id, u.fullName]));
  res.json({ items: items.map((i) => ({ ...i, createdByName: name.get(i.createdById ?? ''), undoneByName: name.get(i.undoneById ?? '') })) });
});

/** Bước 1: kiểm tra các dòng và trả bản xem trước — chưa ghi gì vào CSDL. */
importsRouter.post('/imports/preview', requirePerm('PROJECT_STRUCTURE'), async (req, res) => {
  const { rows } = z.object({ rows: rowsSchema }).parse(req.body);
  res.json(await check(req, rows));
});

/**
 * Bước 2: xác nhận — kiểm tra lại với dữ liệu mới nhất rồi tạo cấu trúc còn thiếu và các vị trí trong một giao dịch.
 * Gửi kèm danh sách mã đã thấy lúc xem trước: nếu khác (ai đó vừa thêm vị trí, hoặc bấm xác nhận hai lần) → 409, xem trước lại.
 */
importsRouter.post('/imports/commit', requirePerm('PROJECT_STRUCTURE'), async (req, res) => {
  const { rows, codes, label } = z.object({ rows: rowsSchema, codes: z.array(z.string()), label: z.string().trim().max(120).optional() }).parse(req.body);
  const project = req.ctx!.project;
  const result = await check(req, rows);
  const valid = result.items.filter((i) => i.status === 'VALID');
  if (valid.length === 0) throw badRequest('Không có dòng hợp lệ để nhập');
  if (valid.map((v) => v.code).join('|') !== codes.join('|')) {
    throw conflict('Danh sách vị trí đã thay đổi so với lúc kiểm tra (có thể đã được nhập rồi) — bấm "Kiểm tra" lại');
  }
  const fileName = label || `Nhập trên web — ${result.totalRows} dòng`;
  const userId = req.user!.id;

  const imp = await prisma.$transaction(
    async (tx) => {
      const blockIds = new Map<string, string>();
      const floorIds = new Map<string, string>();
      const areaIds = new Map<string, { id: string; blockId: string; floorId: string }>();
      const ptIds = new Map<string, string>();

      for (const code of new Set(valid.map((v) => v.block))) {
        const b = await tx.block.upsert({
          where: { projectId_code: { projectId: project.id, code } },
          update: {},
          create: { projectId: project.id, code, name: `Block ${code}`, createdById: userId, updatedById: userId },
        });
        blockIds.set(code, b.id);
      }
      for (const key of new Set(valid.map((v) => `${v.block}|${v.floor}`))) {
        const [bc, fc] = key.split('|');
        const blockId = blockIds.get(bc)!;
        const num = /^T(\d+)$/.exec(fc);
        const f = await tx.floor.upsert({
          where: { blockId_code: { blockId, code: fc } },
          update: {},
          create: { projectId: project.id, blockId, code: fc, name: floorNameFromCode(fc), sortOrder: num ? Number(num[1]) : 0, createdById: userId, updatedById: userId },
        });
        floorIds.set(key, f.id);
      }
      for (const key of new Set(valid.map((v) => `${v.block}|${v.floor}|${v.area}`))) {
        const [bc, fc, ac] = key.split('|');
        const floorId = floorIds.get(`${bc}|${fc}`)!;
        const a = await tx.area.upsert({
          where: { floorId_code: { floorId, code: ac } },
          update: {},
          create: { projectId: project.id, blockId: blockIds.get(bc)!, floorId, code: ac, name: ac, createdById: userId, updatedById: userId },
        });
        areaIds.set(key, { id: a.id, blockId: a.blockId, floorId: a.floorId });
      }
      for (const v of valid) {
        if (ptIds.has(v.product)) continue;
        const pt = await tx.productType.upsert({
          where: { projectId_code: { projectId: project.id, code: v.product } },
          update: {},
          create: { projectId: project.id, code: v.product, workItemId: v.workItemId!, createdById: userId, updatedById: userId },
        });
        ptIds.set(v.product, pt.id);
      }

      const created = await tx.positionImport.create({
        data: {
          projectId: project.id,
          fileName,
          totalRows: result.totalRows,
          createdRows: valid.length,
          errorRows: result.summary.errorRows,
          duplicateRows: result.summary.duplicate,
          createdById: userId,
        },
      });
      const CHUNK = 1000;
      for (let i = 0; i < valid.length; i += CHUNK) {
        await tx.productPosition.createMany({
          data: valid.slice(i, i + CHUNK).map((v) => {
            const a = areaIds.get(`${v.block}|${v.floor}|${v.area}`)!;
            return {
              projectId: project.id,
              code: v.code!,
              blockId: a.blockId,
              floorId: a.floorId,
              areaId: a.id,
              productTypeId: ptIds.get(v.product)!,
              axis: v.axis,
              seq: v.seq,
              designSize: v.designSize,
              drawingRef: v.drawingRef,
              note: v.note,
              importId: created.id,
              createdById: userId,
              updatedById: userId,
            };
          }),
        });
      }
      await logActivity(
        req,
        {
          action: 'IMPORT',
          entityType: 'position_import',
          entityId: created.id,
          summary: `Nhập ${valid.length} vị trí trên web (${fileName})`,
          after: { totalRows: result.totalRows, created: valid.length, errorRows: result.summary.errorRows, duplicates: result.summary.duplicate },
        },
        tx,
      );
      return created;
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
  res.status(201).json(imp);
});

/** Bước 4: hoàn tác lần nhập — chỉ khi các vị trí chưa có dữ liệu nghiệm thu. */
importsRouter.post('/imports/:id/undo', requirePerm('PROJECT_STRUCTURE'), async (req, res) => {
  const id = param(req, 'id');
  const imp = await prisma.positionImport.findFirst({ where: { id, projectId: req.ctx!.project.id } });
  if (!imp) throw notFound();
  if (imp.status === 'UNDONE') throw conflict('Lần nhập này đã được hoàn tác');
  const positions = await prisma.productPosition.findMany({ where: { importId: id }, select: { id: true, code: true } });
  const withData = await positionsWithData(positions.map((p) => p.id));
  if (withData.size > 0) {
    const codes = positions.filter((p) => withData.has(p.id)).map((p) => p.code);
    throw conflict(`Không thể hoàn tác: ${codes.length} vị trí đã có dữ liệu`, { codes: codes.slice(0, 50) });
  }
  await prisma.$transaction(async (tx) => {
    await tx.productPosition.deleteMany({ where: { importId: id } });
    await tx.positionImport.update({ where: { id }, data: { status: 'UNDONE', undoneAt: new Date(), undoneById: req.user!.id } });
    await logActivity(req, { action: 'UNDO_IMPORT', entityType: 'position_import', entityId: id, summary: `Hoàn tác lần nhập ${imp.fileName}: xoá ${positions.length} vị trí` }, tx);
  });
  res.json({ ok: true, removed: positions.length });
});
