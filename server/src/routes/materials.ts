import { Router, type Request } from 'express';
import path from 'node:path';
import { z } from 'zod';
import {
  DispositionType,
  MaterialInspectionStatus,
  MaterialLineResult,
  MinutesSignStatus,
  SupervisorApprovalStatus,
  type Prisma,
} from '@prisma/client';
import { prisma } from '../db.js';
import { requirePerm } from '../middleware/auth.js';
import { logActivity, recordStatusChange } from '../lib/audit.js';
import { optionalDate, optionalString, pagination, param, q } from '../lib/http.js';
import { badRequest, blocked, conflict, forbidden, notFound, type MissingCondition } from '../lib/errors.js';
import { ALLOWED_EXT, ALLOWED_MIME, storage } from '../lib/storage.js';
import { memoryUpload } from '../lib/upload.js';
import { assertReferenceableVersion, SIGN_ROLES } from '../lib/documents.js';
import {
  DISPOSITION_CONFIRM_PERMISSION,
  DISPOSITION_LABEL,
  INSPECTION_STATUS_LABEL,
  LINE_RESULT_LABEL,
  MATERIAL_REFERENCE_TYPES,
  lotUsability,
  missingForConclusion,
  missingForDisposition,
  missingForLineResult,
  requiredRolesFor,
  round3,
  signStatusFrom,
  suggestConclusion,
  validateQuantities,
} from '../lib/materialWorkflow.js';

export const materialsRouter = Router({ mergeParams: true });
const upload = memoryUpload();
const ENTITY = 'material_inspection';
const LINE_ENTITY = 'material_line';
type Tx = Prisma.TransactionClient;

const link = (id: string) => `/inspections/materials/${id}`;

// ───────── Tiện ích chung ─────────

function parsePayload(req: Request): unknown {
  if (typeof req.body?.payload !== 'string') return req.body;
  try {
    return JSON.parse(req.body.payload);
  } catch {
    throw badRequest('Dữ liệu gửi lên không phải JSON hợp lệ');
  }
}

function checkFiles(files: Express.Multer.File[]) {
  for (const f of files) {
    if (!ALLOWED_EXT.has(path.extname(f.originalname).toLowerCase()) || !ALLOWED_MIME.has(f.mimetype)) throw badRequest(`Định dạng không được hỗ trợ: ${f.originalname}`);
  }
}

/** Ghi file trước transaction; trả về hàm tạo bản ghi Attachment trong transaction và hàm dọn file khi lỗi. */
async function stageFiles(files: Express.Multer.File[]) {
  checkFiles(files);
  const stored: { file: Express.Multer.File; key: string }[] = [];
  for (const file of files) stored.push({ file, key: await storage.put(file.buffer, file.originalname) });
  return {
    async save(tx: Tx, projectId: string, entityType: string, entityId: string, kind: string, userId: string) {
      const ids: string[] = [];
      for (const s of stored) {
        const a = await tx.attachment.create({
          data: { projectId, entityType, entityId, kind, fileName: s.file.originalname, mimeType: s.file.mimetype, size: s.file.size, storageKey: s.key, createdById: userId },
        });
        ids.push(a.id);
      }
      return ids;
    },
    async cleanup() {
      await Promise.all(stored.map((s) => storage.remove(s.key).catch(() => undefined)));
    },
  };
}

async function loadInspection(req: Request, id: string) {
  const insp = await prisma.materialInspection.findFirst({ where: { id, projectId: req.ctx!.project.id } });
  if (!insp) throw notFound('Không tìm thấy phiếu nghiệm thu vật liệu');
  return insp;
}

function assertActive(insp: { voidedAt: Date | null }) {
  if (insp.voidedAt) throw conflict('Phiếu đã bị huỷ');
}

/** Sau khi lập biên bản, nội dung phiếu (dòng vật tư, kết quả, kết luận, tham chiếu) được khoá. */
function assertEditable(insp: { signStatus: MinutesSignStatus; voidedAt: Date | null; id: string }) {
  assertActive(insp);
  if (insp.signStatus !== 'NOT_CREATED') {
    throw blocked('Biên bản đã lập — nội dung phiếu đã khoá', [
      { code: 'minutesCreated', message: 'Huỷ lập biên bản (khi chưa có chữ ký) để sửa nội dung phiếu', link: link(insp.id) },
    ]);
  }
}

async function nextCode(projectId: string) {
  const n = (await prisma.materialInspection.count({ where: { projectId } })) + 1;
  return { code: `VL-${String(n).padStart(4, '0')}`, minutesNo: `BB-VL-${String(n).padStart(4, '0')}` };
}

/** Cập nhật trạng thái có điều kiện (chống ghi trùng) và ghi lịch sử. */
async function setStatus<F extends 'inspectionStatus' | 'signStatus' | 'approvalStatus'>(
  req: Request,
  tx: Tx,
  insp: { id: string; projectId: string } & Record<F, string>,
  field: F,
  to: string,
  extra: Prisma.MaterialInspectionUpdateManyMutationInput = {},
  note?: string | null,
  attachmentId?: string | null,
) {
  const from = insp[field];
  const r = await tx.materialInspection.updateMany({
    where: { id: insp.id, [field]: from },
    data: { [field]: to, updatedById: req.user!.id, ...extra },
  });
  if (r.count === 0) throw conflict('Phiếu vừa được người khác cập nhật. Vui lòng tải lại trang.');
  if (from !== to) await recordStatusChange(req, { projectId: insp.projectId, entityType: ENTITY, entityId: insp.id, field, from, to, note, attachmentId }, tx);
}

/** Tính lại trạng thái ký từ các chữ ký còn hiệu lực; đóng tham chiếu khi đã ký đủ. */
async function recomputeSignStatus(req: Request, tx: Tx, inspectionId: string) {
  const insp = await tx.materialInspection.findUniqueOrThrow({ where: { id: inspectionId } });
  const project = req.ctx!.project;
  const sigs = await tx.signature.findMany({ where: { entityType: ENTITY, entityId: inspectionId, voidedAt: null } });
  const to = signStatusFrom(insp.signStatus !== 'NOT_CREATED', [...new Set(sigs.map((s) => s.signRole))], requiredRolesFor(project));
  if (to !== insp.signStatus) await setStatus(req, tx, insp, 'signStatus', to);
  // Phiếu đã ký đủ giữ nguyên revision đã dùng; tham chiếu chuyển sang "đã đóng"
  await tx.documentReference.updateMany({ where: { entityType: ENTITY, entityId: inspectionId }, data: { isOpen: to !== 'SIGNED_ALL' } });
  return to;
}

// ───────── Danh sách, thống kê ─────────

const listInclude = {
  supplier: { select: { id: true, name: true } },
  block: { select: { id: true, code: true, name: true } },
  inspector: { select: { id: true, fullName: true } },
  lines: { select: { id: true, materialName: true, materialCode: true, lotNo: true, deliveredQty: true, passedQty: true, failedQty: true, result: true } },
} satisfies Prisma.MaterialInspectionInclude;

function listWhere(req: Request): Prisma.MaterialInspectionWhereInput {
  const search = q(req, 'search');
  const from = q(req, 'from');
  const to = q(req, 'to');
  const lotNo = q(req, 'lotNo');
  return {
    projectId: req.ctx!.project.id,
    ...(q(req, 'includeVoided') === 'true' ? {} : { voidedAt: null }),
    ...(q(req, 'supplierId') ? { supplierId: q(req, 'supplierId') } : {}),
    ...(q(req, 'blockId') ? { blockId: q(req, 'blockId') } : {}),
    ...(q(req, 'inspectionStatus') ? { inspectionStatus: { in: q(req, 'inspectionStatus')!.split(',') as MaterialInspectionStatus[] } } : {}),
    ...(q(req, 'signStatus') ? { signStatus: q(req, 'signStatus') as MinutesSignStatus } : {}),
    ...(q(req, 'approvalStatus') ? { approvalStatus: q(req, 'approvalStatus') as SupervisorApprovalStatus } : {}),
    ...(q(req, 'materialTypeId') ? { lines: { some: { materialTypeId: q(req, 'materialTypeId') } } } : {}),
    ...(from || to ? { inspectionDate: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(`${to}T23:59:59`) } : {}) } } : {}),
    ...(q(req, 'quarantined') === 'true' ? { lines: { some: { dispositions: { some: { type: 'QUARANTINE', status: 'CONFIRMED' } } } } } : {}),
    ...(q(req, 'dispositionType') ? { lines: { some: { dispositions: { some: { type: q(req, 'dispositionType') as DispositionType, status: { not: 'VOIDED' } } } } } } : {}),
    ...(lotNo ? { lines: { some: { lotNo: { contains: lotNo, mode: 'insensitive' } } } } : {}),
    ...(search
      ? {
          OR: [
            { code: { contains: search, mode: 'insensitive' } },
            { minutesNo: { contains: search, mode: 'insensitive' } },
            { deliveryNoteNo: { contains: search, mode: 'insensitive' } },
            { lines: { some: { OR: [{ materialCode: { contains: search, mode: 'insensitive' } }, { materialName: { contains: search, mode: 'insensitive' } }, { lotNo: { contains: search, mode: 'insensitive' } }] } } },
          ],
        }
      : {}),
  };
}

materialsRouter.get('/material-inspections', async (req, res) => {
  const { skip, take, page, pageSize } = pagination(req);
  const where = listWhere(req);
  const [items, total] = await Promise.all([
    prisma.materialInspection.findMany({ where, include: listInclude, orderBy: [{ inspectionDate: 'desc' }, { code: 'desc' }], skip, take }),
    prisma.materialInspection.count({ where }),
  ]);
  res.json({ items, total, page, pageSize });
});

/** Thống kê vật liệu cho Dashboard (mục 8). */
export async function materialStats(projectId: string) {
  const base: Prisma.MaterialInspectionWhereInput = { projectId, voidedAt: null };
  const [byStatus, total, dispositions, failedSum, quarantinedLots] = await Promise.all([
    prisma.materialInspection.groupBy({ by: ['inspectionStatus'], where: base, _count: true }),
    prisma.materialInspection.count({ where: base }),
    prisma.disposition.groupBy({ by: ['type'], where: { projectId, status: { not: 'VOIDED' }, line: { inspection: { voidedAt: null } } }, _sum: { quantity: true } }),
    prisma.materialInspectionLine.aggregate({ where: { projectId, inspection: { voidedAt: null } }, _sum: { failedQty: true } }),
    prisma.materialInspectionLine.count({ where: { projectId, inspection: { voidedAt: null }, dispositions: { some: { type: 'QUARANTINE', status: 'CONFIRMED' } } } }),
  ]);
  const s = Object.fromEntries(byStatus.map((r) => [r.inspectionStatus, r._count]));
  const byDisposition = Object.fromEntries(dispositions.map((d) => [d.type, round3(d._sum.quantity ?? 0)]));
  const handled = Object.values(byDisposition).reduce((a, b) => a + b, 0);
  return {
    total,
    byStatus: s,
    waiting: (s.NOT_INSPECTED ?? 0) + (s.INSPECTING ?? 0),
    failedQty: round3(failedSum._sum.failedQty ?? 0),
    byDisposition: { ...byDisposition, NONE: round3(Math.max(0, (failedSum._sum.failedQty ?? 0) - handled)) },
    quarantinedLots,
  };
}

/** Tra cứu lô theo mã lô / mã vật tư — kèm điều kiện được phép sử dụng. */
materialsRouter.get('/material-lots', async (req, res) => {
  const search = q(req, 'search');
  const project = req.ctx!.project;
  const lines = await prisma.materialInspectionLine.findMany({
    where: {
      projectId: project.id,
      lotNo: { not: null },
      inspection: { voidedAt: null },
      ...(search ? { OR: [{ lotNo: { contains: search, mode: 'insensitive' } }, { materialCode: { contains: search, mode: 'insensitive' } }, { materialName: { contains: search, mode: 'insensitive' } }] } : {}),
    },
    include: { dispositions: true, inspection: { select: { id: true, code: true, inspectionDate: true, inspectionStatus: true, signStatus: true, approvalStatus: true, voidedAt: true, supplier: { select: { name: true } } } }, unit: { select: { name: true } } },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
  res.json({ items: lines.map((l) => ({ ...l, usability: lotUsability(l, l.inspection, project) })) });
});

// ───────── Tạo / sửa / xoá / huỷ phiếu ─────────

const lineSchema = z.object({
  materialTypeId: optionalString,
  materialName: z.string().trim().min(1, 'Nhập tên vật tư'),
  materialCode: optionalString,
  specification: optionalString,
  unitId: optionalString,
  deliveredQty: z.coerce.number().positive('Số lượng giao phải lớn hơn 0').transform(round3),
  lotNo: optionalString,
  sortOrder: z.number().int().optional(),
});

const headerSchema = z.object({
  minutesNo: optionalString,
  inspectionDate: optionalDate,
  blockId: optionalString,
  supplierId: optionalString,
  deliveryNoteNo: optionalString,
  inspectorId: optionalString,
  supplierRep: optionalString,
  supervisorRep: optionalString,
  note: optionalString,
});

async function validateRefs(req: Request, data: { blockId?: string | null; supplierId?: string | null; inspectorId?: string | null }, lines: z.infer<typeof lineSchema>[] = []) {
  const projectId = req.ctx!.project.id;
  if (data.blockId && !(await prisma.block.findFirst({ where: { id: data.blockId, projectId } }))) throw badRequest('Block không thuộc dự án');
  if (data.supplierId) {
    const o = await prisma.organization.findUnique({ where: { id: data.supplierId } });
    if (!o || o.type !== 'SUPPLIER') throw badRequest('Nhà cung cấp không hợp lệ');
  }
  if (data.inspectorId && !(await prisma.projectMember.findFirst({ where: { projectId, userId: data.inspectorId, active: true } }))) throw badRequest('Người kiểm tra phải là thành viên dự án');
  for (const l of lines) {
    if (l.materialTypeId) {
      const c = await prisma.category.findUnique({ where: { id: l.materialTypeId } });
      if (!c || c.type !== 'MATERIAL_TYPE') throw badRequest('Loại vật tư không hợp lệ');
    }
    if (l.unitId) {
      const c = await prisma.category.findUnique({ where: { id: l.unitId } });
      if (!c || c.type !== 'UNIT') throw badRequest('Đơn vị tính không hợp lệ');
    }
  }
}

materialsRouter.post('/material-inspections', requirePerm('INSPECTION_CREATE'), async (req, res) => {
  const header = headerSchema.parse(req.body);
  const lines = z.array(lineSchema).default([]).parse(req.body.lines ?? []);
  await validateRefs(req, header, lines);
  const projectId = req.ctx!.project.id;
  const userId = req.user!.id;
  let created;
  for (let attempt = 0; attempt < 3; attempt++) {
    const { code, minutesNo } = await nextCode(projectId);
    try {
      created = await prisma.$transaction(async (tx) => {
        const insp = await tx.materialInspection.create({
          data: {
            ...header,
            inspectionDate: header.inspectionDate ?? new Date(),
            minutesNo: header.minutesNo ?? minutesNo,
            inspectorId: header.inspectorId ?? userId,
            code,
            projectId,
            createdById: userId,
            updatedById: userId,
            lines: { create: lines.map((l, i) => ({ ...l, sortOrder: l.sortOrder ?? i + 1, projectId, createdById: userId, updatedById: userId })) },
          },
        });
        await recordStatusChange(req, { projectId, entityType: ENTITY, entityId: insp.id, field: 'inspectionStatus', from: null, to: 'NOT_INSPECTED', note: 'Tạo phiếu' }, tx);
        await logActivity(req, { action: 'CREATE', entityType: ENTITY, entityId: insp.id, summary: `Tạo phiếu nghiệm thu vật liệu ${code} (${lines.length} dòng)`, after: { header, lines } }, tx);
        return insp;
      });
      break;
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002' && attempt < 2) continue;
      throw e;
    }
  }
  res.status(201).json(created);
});

materialsRouter.get('/material-inspections/:id', async (req, res) => {
  const project = req.ctx!.project;
  const insp = await prisma.materialInspection.findFirst({
    where: { id: param(req, 'id'), projectId: project.id },
    include: {
      ...listInclude,
      lines: {
        include: { materialType: { select: { id: true, name: true } }, unit: { select: { id: true, name: true } }, dispositions: { orderBy: { proposedAt: 'asc' } } },
        orderBy: { sortOrder: 'asc' },
      },
    },
  });
  if (!insp) throw notFound('Không tìm thấy phiếu nghiệm thu vật liệu');
  const lineIds = insp.lines.map((l) => l.id);
  const [refs, signatures, history] = await Promise.all([
    prisma.documentReference.findMany({ where: { entityType: ENTITY, entityId: insp.id }, orderBy: { createdAt: 'asc' } }),
    prisma.signature.findMany({ where: { entityType: ENTITY, entityId: insp.id }, orderBy: { signedAt: 'asc' } }),
    prisma.approvalHistory.findMany({ where: { projectId: project.id, OR: [{ entityType: ENTITY, entityId: insp.id }, { entityType: LINE_ENTITY, entityId: { in: lineIds } }] }, orderBy: { createdAt: 'desc' } }),
  ]);
  const versions = await prisma.documentVersion.findMany({
    where: { id: { in: refs.map((r) => r.documentVersionId) } },
    include: { document: { select: { id: true, code: true, name: true, type: { select: { code: true, name: true } } } }, approvalCode: { select: { code: true } } },
  });
  const vmap = new Map(versions.map((v) => [v.id, v]));
  const requiredRoles = requiredRolesFor(project);
  const signedRoles = [...new Set(signatures.filter((s) => !s.voidedAt).map((s) => s.signRole))];
  const lineNames = new Map(insp.lines.map((l) => [l.id, l.materialName]));
  res.json({
    inspection: {
      ...insp,
      lines: insp.lines.map((l) => ({ ...l, usability: lotUsability(l, insp, project) })),
    },
    references: refs.map((r) => {
      const v = vmap.get(r.documentVersionId);
      return {
        ...r,
        version: v
          ? { id: v.id, revision: v.revision, status: v.status, approvalGroup: v.approvalGroup, approvalCode: v.approvalCode?.code, approvalComments: v.approvalComments, document: v.document }
          : null,
      };
    }),
    signatures,
    requiredRoles,
    missingRoles: requiredRoles.filter((r) => !signedRoles.includes(r)),
    signRoles: SIGN_ROLES,
    suggestedConclusion: suggestConclusion(insp.lines),
    lotRequiresSupervisor: project.lotRequiresSupervisor,
    history: history.map((h) => ({ ...h, lineName: h.entityType === LINE_ENTITY ? lineNames.get(h.entityId) : undefined })),
  });
});

materialsRouter.put('/material-inspections/:id', requirePerm('INSPECTION_CREATE'), async (req, res) => {
  const insp = await loadInspection(req, param(req, 'id'));
  assertEditable(insp);
  const data = headerSchema.parse(req.body);
  await validateRefs(req, data);
  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.materialInspection.update({ where: { id: insp.id }, data: { ...data, inspectionDate: data.inspectionDate ?? undefined, updatedById: req.user!.id } });
    await logActivity(req, { action: 'UPDATE', entityType: ENTITY, entityId: insp.id, summary: `Sửa thông tin phiếu ${insp.code}`, before: insp, after: data }, tx);
    return u;
  });
  res.json(updated);
});

/** Xoá: chỉ phiếu chưa lập biên bản, chưa có chữ ký và hướng xử lý đã xác nhận. Còn lại chỉ được huỷ. */
materialsRouter.delete('/material-inspections/:id', async (req, res) => {
  const insp = await loadInspection(req, param(req, 'id'));
  if (!req.ctx!.can('DELETE_UNSIGNED', insp.createdById)) throw forbidden('Chỉ Admin hoặc người tạo được xoá phiếu chưa ký');
  const [sigs, confirmed] = await Promise.all([
    prisma.signature.count({ where: { entityType: ENTITY, entityId: insp.id } }),
    prisma.disposition.count({ where: { line: { inspectionId: insp.id }, status: 'CONFIRMED' } }),
  ]);
  if (insp.signStatus !== 'NOT_CREATED' || sigs > 0 || confirmed > 0) throw conflict('Phiếu đã lập biên bản / có chữ ký / có hướng xử lý đã xác nhận — chỉ được huỷ (có lý do)');
  await prisma.$transaction(async (tx) => {
    await tx.documentReference.deleteMany({ where: { entityType: ENTITY, entityId: insp.id } });
    await tx.attachment.updateMany({ where: { projectId: insp.projectId, OR: [{ entityType: ENTITY, entityId: insp.id }, { entityType: LINE_ENTITY, entityId: { in: (await tx.materialInspectionLine.findMany({ where: { inspectionId: insp.id }, select: { id: true } })).map((l) => l.id) } }] }, data: { voidedAt: new Date(), voidReason: 'Xoá phiếu chưa ký' } });
    await tx.materialInspection.delete({ where: { id: insp.id } });
    await logActivity(req, { action: 'DELETE', entityType: ENTITY, entityId: insp.id, summary: `Xoá phiếu chưa ký ${insp.code}`, before: insp }, tx);
  });
  res.json({ ok: true });
});

materialsRouter.post('/material-inspections/:id/void', requirePerm('VOID_SIGNED'), async (req, res) => {
  const { reason } = z.object({ reason: z.string().trim().min(3, 'Nhập lý do huỷ') }).parse(req.body);
  const insp = await loadInspection(req, param(req, 'id'));
  assertActive(insp);
  const r = await prisma.$transaction(async (tx) => {
    const g = await tx.materialInspection.updateMany({ where: { id: insp.id, voidedAt: null }, data: { voidedAt: new Date(), voidReason: reason, updatedById: req.user!.id } });
    if (g.count === 0) throw conflict('Phiếu vừa được người khác cập nhật');
    await tx.documentReference.updateMany({ where: { entityType: ENTITY, entityId: insp.id }, data: { isOpen: false } });
    await recordStatusChange(req, { projectId: insp.projectId, entityType: ENTITY, entityId: insp.id, field: 'voided', from: null, to: 'VOIDED', note: reason }, tx);
    await logActivity(req, { action: 'VOID', entityType: ENTITY, entityId: insp.id, summary: `Huỷ phiếu ${insp.code}: ${reason}` }, tx);
    return tx.materialInspection.findUniqueOrThrow({ where: { id: insp.id } });
  });
  res.json(r);
});

// ───────── Dòng vật tư ─────────

async function loadLine(req: Request, lineId: string) {
  const line = await prisma.materialInspectionLine.findFirst({ where: { id: lineId, projectId: req.ctx!.project.id }, include: { inspection: true, dispositions: true } });
  if (!line) throw notFound('Không tìm thấy dòng vật tư');
  return line;
}

materialsRouter.post('/material-inspections/:id/lines', requirePerm('INSPECTION_CREATE'), async (req, res) => {
  const insp = await loadInspection(req, param(req, 'id'));
  assertEditable(insp);
  const data = lineSchema.parse(req.body);
  await validateRefs(req, {}, [data]);
  const max = await prisma.materialInspectionLine.aggregate({ where: { inspectionId: insp.id }, _max: { sortOrder: true } });
  const line = await prisma.$transaction(async (tx) => {
    const l = await tx.materialInspectionLine.create({ data: { ...data, sortOrder: data.sortOrder ?? (max._max.sortOrder ?? 0) + 1, inspectionId: insp.id, projectId: insp.projectId, createdById: req.user!.id, updatedById: req.user!.id } });
    await logActivity(req, { action: 'CREATE', entityType: LINE_ENTITY, entityId: l.id, summary: `Thêm dòng ${l.materialName} vào phiếu ${insp.code}`, after: data }, tx);
    return l;
  });
  res.status(201).json(line);
});

/** Sửa dòng: nếu đổi số lượng giao khi đã có kết quả → kết quả về Chưa kiểm tra (phải xác nhận lại). */
materialsRouter.put('/material-lines/:lineId', requirePerm('INSPECTION_CREATE'), async (req, res) => {
  const line = await loadLine(req, param(req, 'lineId'));
  assertEditable(line.inspection);
  const data = lineSchema.partial().parse(req.body);
  await validateRefs(req, {}, [data as z.infer<typeof lineSchema>]);
  const qtyChanged = data.deliveredQty !== undefined && Math.abs(data.deliveredQty - line.deliveredQty) > 1e-6;
  if (qtyChanged && line.dispositions.some((d) => d.status !== 'VOIDED')) throw conflict('Dòng đã có hướng xử lý — huỷ hướng xử lý trước khi đổi số lượng giao');
  const updated = await prisma.$transaction(async (tx) => {
    const reset = qtyChanged && line.result !== 'NOT_INSPECTED';
    const u = await tx.materialInspectionLine.update({
      where: { id: line.id },
      data: { ...data, ...(reset ? { result: 'NOT_INSPECTED', passedQty: 0, failedQty: 0, confirmedById: null, confirmedAt: null } : {}), updatedById: req.user!.id },
    });
    if (reset) {
      await recordStatusChange(req, { projectId: line.projectId, entityType: LINE_ENTITY, entityId: line.id, field: 'result', from: line.result, to: 'NOT_INSPECTED', note: 'Đổi số lượng giao — cần kiểm tra lại' }, tx);
      if (['PASSED', 'FAILED', 'PARTIAL', 'AWAITING_DOCS', 'PENDING_ACTION'].includes(line.inspection.inspectionStatus)) {
        await setStatus(req, tx, line.inspection, 'inspectionStatus', 'INSPECTING', { concludedAt: null, concludedById: null }, 'Kết quả dòng thay đổi — cần kết luận lại');
      }
    }
    await logActivity(req, { action: 'UPDATE', entityType: LINE_ENTITY, entityId: line.id, summary: `Sửa dòng ${u.materialName} (phiếu ${line.inspection.code})`, before: line, after: data }, tx);
    return u;
  });
  res.json(updated);
});

materialsRouter.delete('/material-lines/:lineId', requirePerm('INSPECTION_CREATE'), async (req, res) => {
  const line = await loadLine(req, param(req, 'lineId'));
  assertEditable(line.inspection);
  if (line.dispositions.some((d) => d.status === 'CONFIRMED')) throw conflict('Dòng có hướng xử lý đã xác nhận, không được xoá');
  await prisma.$transaction(async (tx) => {
    await tx.materialInspectionLine.delete({ where: { id: line.id } });
    await logActivity(req, { action: 'DELETE', entityType: LINE_ENTITY, entityId: line.id, summary: `Xoá dòng ${line.materialName} khỏi phiếu ${line.inspection.code}`, before: line }, tx);
  });
  res.json({ ok: true });
});

const resultSchema = z.object({
  result: z.nativeEnum(MaterialLineResult),
  passedQty: z.coerce.number().min(0).transform(round3),
  failedQty: z.coerce.number().min(0).transform(round3),
  resultNote: optionalString,
  confirm: z.boolean().default(false),
});

/** Ghi kết quả dòng — người kiểm tra xác nhận; hệ thống không tự kết luận. */
materialsRouter.post('/material-lines/:lineId/result', requirePerm('INSPECTION_CONCLUDE'), async (req, res) => {
  const line = await loadLine(req, param(req, 'lineId'));
  assertEditable(line.inspection);
  const body = resultSchema.parse(req.body);
  const missing = missingForLineResult(body.result, { deliveredQty: line.deliveredQty, passedQty: body.passedQty, failedQty: body.failedQty, confirmed: body.confirm, note: body.resultNote });
  const activeDisp = round3(line.dispositions.filter((d) => d.status !== 'VOIDED').reduce((s, d) => s + d.quantity, 0));
  if (activeDisp > body.failedQty + 1e-6) missing.push({ code: 'dispositionExceeds', message: `Đã có hướng xử lý cho ${activeDisp} — số lượng không đạt không được nhỏ hơn` });
  if (missing.length) throw blocked('Chưa đủ điều kiện ghi kết quả', missing);
  const updated = await prisma.$transaction(async (tx) => {
    const g = await tx.materialInspectionLine.updateMany({
      where: { id: line.id, updatedAt: line.updatedAt },
      data: {
        result: body.result,
        passedQty: body.passedQty,
        failedQty: body.failedQty,
        resultNote: body.resultNote ?? null,
        confirmedById: body.result === 'NOT_INSPECTED' ? null : req.user!.id,
        confirmedAt: body.result === 'NOT_INSPECTED' ? null : new Date(),
        updatedById: req.user!.id,
      },
    });
    if (g.count === 0) throw conflict('Dòng vật tư vừa được người khác cập nhật. Vui lòng tải lại trang.');
    await recordStatusChange(
      req,
      { projectId: line.projectId, entityType: LINE_ENTITY, entityId: line.id, field: 'result', from: line.result, to: body.result, note: `Đạt ${body.passedQty} / Không đạt ${body.failedQty}${body.resultNote ? ` — ${body.resultNote}` : ''}` },
      tx,
    );
    const insp = line.inspection;
    if (insp.inspectionStatus === 'NOT_INSPECTED') {
      await setStatus(req, tx, insp, 'inspectionStatus', 'INSPECTING', {}, 'Bắt đầu ghi kết quả');
    } else if (insp.inspectionStatus !== 'INSPECTING') {
      // Kết quả dòng thay đổi sau khi đã kết luận → phải kết luận lại
      await setStatus(req, tx, insp, 'inspectionStatus', 'INSPECTING', { concludedAt: null, concludedById: null }, 'Kết quả dòng thay đổi — cần kết luận lại');
    }
    await logActivity(req, { action: 'CONFIRM', entityType: LINE_ENTITY, entityId: line.id, summary: `${line.materialName}: ${LINE_RESULT_LABEL[body.result]} (đạt ${body.passedQty}, không đạt ${body.failedQty})`, before: { result: line.result, passedQty: line.passedQty, failedQty: line.failedQty }, after: body }, tx);
    return tx.materialInspectionLine.findUniqueOrThrow({ where: { id: line.id } });
  });
  res.json(updated);
});

// ───────── Kết luận phiếu ─────────

const conclusionSchema = z.object({
  status: z.enum(['PASSED', 'FAILED', 'PARTIAL', 'AWAITING_DOCS', 'PENDING_ACTION']),
  note: optionalString,
  confirm: z.boolean().default(false),
});

materialsRouter.post('/material-inspections/:id/conclude', requirePerm('INSPECTION_CONCLUDE'), async (req, res) => {
  const insp = await loadInspection(req, param(req, 'id'));
  assertEditable(insp);
  const body = conclusionSchema.parse(req.body);
  const lines = await prisma.materialInspectionLine.findMany({ where: { inspectionId: insp.id }, include: { dispositions: true } });
  const missing: MissingCondition[] = [];
  if (!body.confirm) missing.push({ code: 'confirm', message: 'Người kiểm tra phải xác nhận kết luận (hệ thống không tự kết luận)' });
  if ((body.status === 'AWAITING_DOCS' || body.status === 'PENDING_ACTION') && !body.note) missing.push({ code: 'note', message: 'Ghi rõ nội dung chờ bổ sung / chờ xử lý' });
  missing.push(
    ...missingForConclusion(
      body.status,
      lines.map((l) => ({ ...l, dispositionQty: round3(l.dispositions.filter((d) => d.status !== 'VOIDED').reduce((s, d) => s + d.quantity, 0)) })),
      link(insp.id),
    ),
  );
  if (missing.length) throw blocked('Chưa đủ điều kiện kết luận', missing);
  await prisma.$transaction(async (tx) => {
    await setStatus(req, tx, insp, 'inspectionStatus', body.status, { concludedAt: new Date(), concludedById: req.user!.id, conclusionNote: body.note ?? null }, body.note ?? null);
    await logActivity(req, { action: 'CONFIRM', entityType: ENTITY, entityId: insp.id, summary: `Kết luận phiếu ${insp.code}: ${INSPECTION_STATUS_LABEL[body.status]}`, before: { inspectionStatus: insp.inspectionStatus }, after: body }, tx);
  });
  res.json(await prisma.materialInspection.findUniqueOrThrow({ where: { id: insp.id } }));
});

// ───────── Hướng xử lý phần không đạt ─────────

const dispositionSchema = z.object({
  type: z.nativeEnum(DispositionType),
  quantity: z.coerce.number().transform(round3),
  returnDate: optionalDate,
  returnDocNo: optionalString,
  replacementInspectionId: optionalString,
  quarantineLocation: optionalString,
  reason: optionalString,
  deadline: optionalDate,
  conditions: optionalString,
  usageScope: optionalString,
  note: optionalString,
});

async function checkReplacement(req: Request, id: string | null | undefined, selfId: string) {
  if (!id) return;
  if (id === selfId) throw badRequest('Phiếu hàng thay thế phải là phiếu khác');
  if (!(await prisma.materialInspection.findFirst({ where: { id, projectId: req.ctx!.project.id, voidedAt: null } }))) throw badRequest('Phiếu hàng thay thế không hợp lệ');
}

/** Đề xuất hướng xử lý (QA/QC lập); người có thẩm quyền xác nhận ở bước sau. */
materialsRouter.post('/material-lines/:lineId/dispositions', requirePerm('INSPECTION_CREATE'), async (req, res) => {
  const line = await loadLine(req, param(req, 'lineId'));
  assertActive(line.inspection);
  const data = dispositionSchema.parse(req.body);
  const used = round3(line.dispositions.filter((d) => d.status !== 'VOIDED').reduce((s, d) => s + d.quantity, 0));
  const missing = missingForDisposition(data, round3(line.failedQty - used));
  if (!(line.failedQty > 0)) missing.unshift({ code: 'noFailed', message: 'Dòng chưa có số lượng không đạt' });
  if (missing.length) throw blocked('Chưa đủ thông tin hướng xử lý', missing);
  await checkReplacement(req, data.replacementInspectionId, line.inspectionId);
  const d = await prisma.$transaction(async (tx) => {
    const created = await tx.disposition.create({ data: { ...data, projectId: line.projectId, lineId: line.id, proposedById: req.user!.id } });
    await recordStatusChange(req, { projectId: line.projectId, entityType: 'disposition', entityId: created.id, field: 'status', from: null, to: 'PROPOSED', note: `${DISPOSITION_LABEL[data.type]} ${data.quantity} — ${line.materialName}` }, tx);
    await logActivity(req, { action: 'CREATE', entityType: 'disposition', entityId: created.id, summary: `Đề xuất ${DISPOSITION_LABEL[data.type]} ${data.quantity} cho ${line.materialName} (phiếu ${line.inspection.code})`, after: data }, tx);
    return created;
  });
  res.status(201).json(d);
});

const confirmSchema = z.object({
  replacementInspectionId: optionalString,
  note: optionalString,
});

/**
 * Xác nhận hướng xử lý — đúng vai trò:
 *  Trả hàng / đổi hàng: Chỉ huy trưởng, Giám đốc dự án; Cách ly: Bộ phận hồ sơ, Giám đốc dự án;
 *  Chấp nhận có điều kiện: Giám đốc dự án, bắt buộc kèm văn bản chấp thuận của tư vấn.
 */
materialsRouter.post('/dispositions/:did/confirm', upload.array('files', 5), async (req, res) => {
  const ctx = req.ctx!;
  const disp = await prisma.disposition.findFirst({ where: { id: param(req, 'did'), projectId: ctx.project.id }, include: { line: { include: { inspection: true } } } });
  if (!disp) throw notFound('Không tìm thấy hướng xử lý');
  ctx.require(DISPOSITION_CONFIRM_PERMISSION[disp.type]);
  assertActive(disp.line.inspection);
  if (disp.status !== 'PROPOSED') throw conflict(`Hướng xử lý đang ở trạng thái ${disp.status === 'CONFIRMED' ? 'Đã xác nhận' : 'Đã huỷ'}`);
  const body = confirmSchema.parse(parsePayload(req));
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (disp.type === 'CONDITIONAL' && files.length === 0) {
    throw blocked('Thiếu văn bản chấp thuận', [{ code: 'approvalDoc', message: 'Chấp nhận có điều kiện phải đính văn bản chấp thuận của tư vấn giám sát' }]);
  }
  await checkReplacement(req, body.replacementInspectionId, disp.line.inspectionId);
  const staged = await stageFiles(files);
  const result = await prisma
    .$transaction(async (tx) => {
      const g = await tx.disposition.updateMany({
        where: { id: disp.id, status: 'PROPOSED' },
        data: {
          status: 'CONFIRMED',
          confirmedById: req.user!.id,
          confirmedByName: req.user!.fullName,
          confirmedRole: ctx.roleLabel,
          confirmedAt: new Date(),
          ...(body.replacementInspectionId ? { replacementInspectionId: body.replacementInspectionId } : {}),
          ...(body.note ? { note: body.note } : {}),
        },
      });
      if (g.count === 0) throw conflict('Hướng xử lý vừa được người khác cập nhật');
      const ids = await staged.save(tx, disp.projectId, 'disposition', disp.id, 'APPROVED', req.user!.id);
      if (ids[0]) await tx.disposition.update({ where: { id: disp.id }, data: { attachmentId: ids[0] } });
      await recordStatusChange(req, { projectId: disp.projectId, entityType: 'disposition', entityId: disp.id, field: 'status', from: 'PROPOSED', to: 'CONFIRMED', note: `${DISPOSITION_LABEL[disp.type]} ${disp.quantity} — ${disp.line.materialName}`, attachmentId: ids[0] }, tx);
      await logActivity(req, { action: 'CONFIRM', entityType: 'disposition', entityId: disp.id, summary: `Xác nhận ${DISPOSITION_LABEL[disp.type]} ${disp.quantity} cho ${disp.line.materialName} (phiếu ${disp.line.inspection.code})` }, tx);
      return tx.disposition.findUniqueOrThrow({ where: { id: disp.id } });
    })
    .catch(async (e) => {
      await staged.cleanup();
      throw e;
    });
  res.json(result);
});

materialsRouter.post('/dispositions/:did/void', async (req, res) => {
  const ctx = req.ctx!;
  const { reason } = z.object({ reason: z.string().trim().min(3, 'Nhập lý do') }).parse(req.body);
  const disp = await prisma.disposition.findFirst({ where: { id: param(req, 'did'), projectId: ctx.project.id }, include: { line: { include: { inspection: true } } } });
  if (!disp) throw notFound();
  if (disp.status === 'VOIDED') throw conflict('Hướng xử lý đã huỷ');
  // Đề xuất: người đề xuất hoặc QA/QC; đã xác nhận: chỉ người có quyền huỷ dữ liệu đã ký
  const allowed = disp.status === 'CONFIRMED' ? ctx.can('VOID_SIGNED') : disp.proposedById === req.user!.id || ctx.can('INSPECTION_CREATE');
  if (!allowed) throw forbidden();
  const r = await prisma.$transaction(async (tx) => {
    const g = await tx.disposition.updateMany({ where: { id: disp.id, status: disp.status }, data: { status: 'VOIDED', voidedAt: new Date(), voidReason: reason } });
    if (g.count === 0) throw conflict('Hướng xử lý vừa được người khác cập nhật');
    await recordStatusChange(req, { projectId: disp.projectId, entityType: 'disposition', entityId: disp.id, field: 'status', from: disp.status, to: 'VOIDED', note: reason }, tx);
    await logActivity(req, { action: 'VOID', entityType: 'disposition', entityId: disp.id, summary: `Huỷ hướng xử lý ${DISPOSITION_LABEL[disp.type]} (${disp.line.materialName}): ${reason}` }, tx);
    return tx.disposition.findUniqueOrThrow({ where: { id: disp.id } });
  });
  res.json(r);
});

// ───────── Hồ sơ đối chiếu (chỉ revision Đã ký duyệt) ─────────

materialsRouter.post('/material-inspections/:id/references', requirePerm('INSPECTION_CREATE'), async (req, res) => {
  const insp = await loadInspection(req, param(req, 'id'));
  assertEditable(insp);
  const { documentVersionId } = z.object({ documentVersionId: z.string().uuid() }).parse(req.body);
  // Nguyên tắc 1.2.4: chỉ revision Đã ký duyệt (A/B), đúng loại hồ sơ; ghim cố định revision
  const info = await assertReferenceableVersion(insp.projectId, documentVersionId, MATERIAL_REFERENCE_TYPES);
  const exists = await prisma.documentReference.findFirst({ where: { entityType: ENTITY, entityId: insp.id, documentVersionId } });
  if (exists) throw conflict('Hồ sơ này đã được tham chiếu');
  const ref = await prisma.$transaction(async (tx) => {
    const r = await tx.documentReference.create({
      data: { projectId: insp.projectId, entityType: ENTITY, entityId: insp.id, entityLabel: `Phiếu nghiệm thu vật liệu ${insp.code}`, documentVersionId, isOpen: true, createdById: req.user!.id },
    });
    await logActivity(req, { action: 'CREATE', entityType: 'document_reference', entityId: r.id, summary: `Phiếu ${insp.code} tham chiếu ${info.documentCode} Rev.${info.revision} (mã ${info.approvalCode})`, after: info }, tx);
    return r;
  });
  res.status(201).json({ ...ref, info });
});

materialsRouter.delete('/material-inspections/:id/references/:refId', requirePerm('INSPECTION_CREATE'), async (req, res) => {
  const insp = await loadInspection(req, param(req, 'id'));
  assertEditable(insp);
  const ref = await prisma.documentReference.findFirst({ where: { id: param(req, 'refId'), entityType: ENTITY, entityId: insp.id } });
  if (!ref) throw notFound();
  await prisma.$transaction(async (tx) => {
    await tx.documentReference.delete({ where: { id: ref.id } });
    await logActivity(req, { action: 'DELETE', entityType: 'document_reference', entityId: ref.id, summary: `Bỏ tham chiếu hồ sơ khỏi phiếu ${insp.code}`, before: ref }, tx);
  });
  res.json({ ok: true });
});

// ───────── Biên bản, chữ ký ─────────

/** Lập biên bản: phiếu đã kết luận, hồ sơ đối chiếu vẫn còn hiệu lực. Sau đó nội dung phiếu bị khoá. */
materialsRouter.post('/material-inspections/:id/minutes', requirePerm('INSPECTION_CREATE'), async (req, res) => {
  const insp = await loadInspection(req, param(req, 'id'));
  assertActive(insp);
  if (insp.signStatus !== 'NOT_CREATED') throw conflict('Biên bản đã được lập');
  const missing: MissingCondition[] = [];
  if (!['PASSED', 'FAILED', 'PARTIAL'].includes(insp.inspectionStatus)) {
    missing.push({ code: 'notConcluded', message: `Phiếu chưa kết luận Đạt / Không đạt / Đạt một phần (hiện: ${INSPECTION_STATUS_LABEL[insp.inspectionStatus]})`, link: link(insp.id) });
  }
  const refs = await prisma.documentReference.findMany({ where: { entityType: ENTITY, entityId: insp.id } });
  if (refs.length === 0) missing.push({ code: 'noReference', message: 'Chưa đối chiếu hồ sơ đã ký duyệt (hồ sơ vật liệu, catalogue, bản vẽ)', link: link(insp.id) });
  const versions = await prisma.documentVersion.findMany({ where: { id: { in: refs.map((r) => r.documentVersionId) } }, include: { document: true } });
  for (const v of versions) {
    if (v.status !== 'APPROVED') {
      missing.push({ code: `refOutdated:${v.id}`, message: `${v.document.code} Rev.${v.revision} không còn hiệu lực (${v.status === 'SUPERSEDED' ? 'Đã thay thế' : v.status}) — chọn revision hiện hành`, link: `/documents/${v.documentId}` });
    }
  }
  if (missing.length) throw blocked('Chưa đủ điều kiện lập biên bản', missing);
  await prisma.$transaction(async (tx) => {
    await setStatus(req, tx, insp, 'signStatus', 'CREATED_UNSIGNED', { minutesCreatedAt: new Date(), minutesNo: insp.minutesNo ?? (await nextCode(insp.projectId)).minutesNo }, 'Lập biên bản');
    await logActivity(req, { action: 'CREATE', entityType: ENTITY, entityId: insp.id, summary: `Lập biên bản ${insp.minutesNo ?? ''} cho phiếu ${insp.code}` }, tx);
  });
  res.json(await prisma.materialInspection.findUniqueOrThrow({ where: { id: insp.id } }));
});

materialsRouter.post('/material-inspections/:id/minutes/cancel', requirePerm('INSPECTION_CREATE'), async (req, res) => {
  const insp = await loadInspection(req, param(req, 'id'));
  assertActive(insp);
  const { reason } = z.object({ reason: z.string().trim().min(3, 'Nhập lý do') }).parse(req.body);
  if (insp.signStatus === 'NOT_CREATED') throw conflict('Biên bản chưa được lập');
  const sigs = await prisma.signature.count({ where: { entityType: ENTITY, entityId: insp.id, voidedAt: null } });
  if (sigs > 0 || insp.approvalStatus !== 'NOT_SUBMITTED') throw conflict('Biên bản đã có chữ ký hoặc đã trình tư vấn — không huỷ lập được');
  await prisma.$transaction(async (tx) => {
    await setStatus(req, tx, insp, 'signStatus', 'NOT_CREATED', { minutesCreatedAt: null }, `Huỷ lập biên bản: ${reason}`);
    await logActivity(req, { action: 'UPDATE', entityType: ENTITY, entityId: insp.id, summary: `Huỷ lập biên bản phiếu ${insp.code}: ${reason}` }, tx);
  });
  res.json(await prisma.materialInspection.findUniqueOrThrow({ where: { id: insp.id } }));
});

const signatureSchema = z.object({
  signerName: z.string().trim().min(1, 'Nhập người ký'),
  organization: optionalString,
  signRole: z.string().trim().min(1, 'Chọn vai trò ký'),
  signedAt: optionalDate,
  method: z.enum(['WET_SCAN', 'IN_SYSTEM']).default('WET_SCAN'),
  note: optionalString,
});

/** QA/QC ghi nhận từng chữ ký trên biên bản (mục 9.4). */
materialsRouter.post('/material-inspections/:id/signatures', requirePerm('INSPECTION_CREATE'), upload.single('file'), async (req, res) => {
  const insp = await loadInspection(req, param(req, 'id'));
  assertActive(insp);
  const data = signatureSchema.parse(parsePayload(req));
  if (!data.signedAt) throw badRequest('Nhập ngày ký');
  if (insp.signStatus === 'NOT_CREATED') throw blocked('Chưa lập biên bản', [{ code: 'noMinutes', message: 'Lập biên bản trước khi ghi nhận chữ ký', link: link(insp.id) }]);
  const staged = await stageFiles(req.file ? [req.file] : []);
  const r = await prisma
    .$transaction(async (tx) => {
      const ids = await staged.save(tx, insp.projectId, ENTITY, insp.id, 'MINUTES', req.user!.id);
      const s = await tx.signature.create({
        data: { projectId: insp.projectId, entityType: ENTITY, entityId: insp.id, signerName: data.signerName, organization: data.organization ?? null, signRole: data.signRole, signedAt: data.signedAt!, method: data.method, note: data.note ?? null, attachmentId: ids[0] ?? null, recordedById: req.user!.id },
      });
      const status = await recomputeSignStatus(req, tx, insp.id);
      await logActivity(req, { action: 'SIGN', entityType: ENTITY, entityId: insp.id, summary: `Ghi nhận chữ ký ${data.signerName} (${SIGN_ROLES[data.signRole] ?? data.signRole}) — biên bản ${insp.minutesNo}`, after: data }, tx);
      return { signature: s, signStatus: status };
    })
    .catch(async (e) => {
      await staged.cleanup();
      throw e;
    });
  res.status(201).json(r);
});

materialsRouter.post('/material-inspections/:id/signatures/:sid/void', requirePerm('VOID_SIGNED'), async (req, res) => {
  const insp = await loadInspection(req, param(req, 'id'));
  assertActive(insp);
  const { reason } = z.object({ reason: z.string().trim().min(3, 'Nhập lý do') }).parse(req.body);
  const sig = await prisma.signature.findFirst({ where: { id: param(req, 'sid'), entityType: ENTITY, entityId: insp.id, voidedAt: null } });
  if (!sig) throw notFound();
  const r = await prisma.$transaction(async (tx) => {
    await tx.signature.update({ where: { id: sig.id }, data: { voidedAt: new Date(), voidReason: reason } });
    const status = await recomputeSignStatus(req, tx, insp.id);
    await logActivity(req, { action: 'VOID', entityType: ENTITY, entityId: insp.id, summary: `Huỷ chữ ký ${sig.signerName} trên biên bản ${insp.minutesNo}: ${reason}` }, tx);
    return { signStatus: status };
  });
  res.json(r);
});

// ───────── Trình tư vấn, ghi nhận kết quả tư vấn ─────────

materialsRouter.post('/material-inspections/:id/submit', requirePerm('INSPECTION_CREATE'), async (req, res) => {
  const insp = await loadInspection(req, param(req, 'id'));
  assertActive(insp);
  const { submittedAt } = z.object({ submittedAt: optionalDate }).parse(req.body);
  if (!['NOT_SUBMITTED', 'REJECTED'].includes(insp.approvalStatus)) throw conflict('Phiếu đã trình tư vấn hoặc đã có kết quả');
  if (insp.signStatus === 'NOT_CREATED') throw blocked('Chưa lập biên bản', [{ code: 'noMinutes', message: 'Lập biên bản trước khi trình tư vấn', link: link(insp.id) }]);
  await prisma.$transaction(async (tx) => {
    await setStatus(req, tx, insp, 'approvalStatus', 'SUBMITTED', { submittedAt: submittedAt ?? new Date() }, insp.approvalStatus === 'REJECTED' ? 'Trình lại tư vấn' : 'Trình tư vấn');
    await logActivity(req, { action: 'STATUS', entityType: ENTITY, entityId: insp.id, summary: `Trình tư vấn phiếu ${insp.code}` }, tx);
  });
  res.json(await prisma.materialInspection.findUniqueOrThrow({ where: { id: insp.id } }));
});

const supervisorSchema = z.object({
  result: z.enum(['ACCEPTED', 'REJECTED']),
  resultAt: optionalDate,
  resultBy: z.string().trim().min(1, 'Nhập người xác nhận của tư vấn'),
  note: optionalString,
});

/** Kết quả của tư vấn được QA/QC ghi nhận kèm văn bản của tư vấn (bắt buộc). */
materialsRouter.post('/material-inspections/:id/supervisor-result', requirePerm('INSPECTION_CONCLUDE'), upload.array('files', 5), async (req, res) => {
  const insp = await loadInspection(req, param(req, 'id'));
  assertActive(insp);
  const body = supervisorSchema.parse(parsePayload(req));
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (insp.approvalStatus !== 'SUBMITTED') throw conflict('Phiếu chưa ở trạng thái Đã trình tư vấn');
  const missing: MissingCondition[] = [];
  if (files.length === 0) missing.push({ code: 'supervisorDoc', message: 'Đính văn bản / biên bản có xác nhận của tư vấn giám sát' });
  if (body.result === 'REJECTED' && !body.note) missing.push({ code: 'note', message: 'Ghi nội dung tư vấn không chấp nhận' });
  if (missing.length) throw blocked('Chưa đủ điều kiện ghi nhận kết quả tư vấn', missing);
  const staged = await stageFiles(files);
  await prisma
    .$transaction(async (tx) => {
      const ids = await staged.save(tx, insp.projectId, ENTITY, insp.id, 'APPROVED', req.user!.id);
      await setStatus(req, tx, insp, 'approvalStatus', body.result, { supervisorResultAt: body.resultAt ?? new Date(), supervisorResultBy: body.resultBy, supervisorNote: body.note ?? null }, body.note ?? null, ids[0]);
      await logActivity(req, { action: 'CONFIRM', entityType: ENTITY, entityId: insp.id, summary: `Ghi nhận kết quả tư vấn phiếu ${insp.code}: ${body.result === 'ACCEPTED' ? 'xác nhận đạt' : 'không chấp nhận'}`, after: body }, tx);
    })
    .catch(async (e) => {
      await staged.cleanup();
      throw e;
    });
  res.json(await prisma.materialInspection.findUniqueOrThrow({ where: { id: insp.id } }));
});
