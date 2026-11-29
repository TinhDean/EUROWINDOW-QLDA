import { Router, type Request } from 'express';
import path from 'node:path';
import { z } from 'zod';
import { ApprovalGroup, DocumentStatus, type Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { requirePerm } from '../middleware/auth.js';
import { logActivity, recordStatusChange } from '../lib/audit.js';
import { optionalDate, optionalString, pagination, param, q } from '../lib/http.js';
import { badRequest, blocked, conflict, forbidden, notFound } from '../lib/errors.js';
import { ALLOWED_EXT, ALLOWED_MIME, storage } from '../lib/storage.js';
import { formOnly } from '../lib/upload.js';
import {
  STATUS_LABEL,
  canCreateRevision,
  missingForAction,
  nextRevisionLabel,
  overdueKind,
  permissionFor,
  targetStatus,
  type DocumentAction,
} from '../lib/documentWorkflow.js';
import { SIGN_ROLES, ensureApprovalCodes, notify, syncDocument } from '../lib/documents.js';
import { dateRange, parseReportFilter, type ReportFilter } from '../lib/progress.js';

export const documentsRouter = Router({ mergeParams: true });

// ───────── Bảng mã duyệt theo dự án ─────────

documentsRouter.get('/approval-codes', async (req, res) => {
  const projectId = req.ctx!.project.id;
  await ensureApprovalCodes(projectId);
  const items = await prisma.approvalCode.findMany({ where: { projectId }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] });
  res.json({ items });
});

const codeSchema = z.object({
  code: z.string().trim().min(1, 'Nhập ký hiệu').max(10),
  description: z.string().trim().min(1, 'Nhập mô tả'),
  group: z.nativeEnum(ApprovalGroup),
  sortOrder: z.number().int().optional(),
  active: z.boolean().optional(),
});

documentsRouter.post('/approval-codes', requirePerm('PROJECT_SETTINGS'), async (req, res) => {
  const data = codeSchema.parse(req.body);
  const item = await prisma.approvalCode.create({ data: { ...data, projectId: req.ctx!.project.id, createdById: req.user!.id, updatedById: req.user!.id } });
  await logActivity(req, { action: 'CREATE', entityType: 'approval_code', entityId: item.id, summary: `Thêm mã duyệt ${item.code}`, after: data });
  res.status(201).json(item);
});

documentsRouter.put('/approval-codes/:id', requirePerm('PROJECT_SETTINGS'), async (req, res) => {
  const id = param(req, 'id');
  const data = codeSchema.partial().parse(req.body);
  const before = await prisma.approvalCode.findFirst({ where: { id, projectId: req.ctx!.project.id }, include: { _count: { select: { versions: true } } } });
  if (!before) throw notFound();
  if (before._count.versions > 0 && ((data.group && data.group !== before.group) || (data.code && data.code !== before.code))) {
    throw conflict('Mã đã được dùng cho hồ sơ, không được đổi ký hiệu hoặc nhóm; chỉ được ngừng sử dụng');
  }
  const item = await prisma.approvalCode.update({ where: { id }, data: { ...data, updatedById: req.user!.id } });
  await logActivity(req, { action: 'UPDATE', entityType: 'approval_code', entityId: id, summary: `Cập nhật mã duyệt ${item.code}`, before, after: data });
  res.json(item);
});

// ───────── Danh sách hồ sơ ─────────

const versionInclude = { approvalCode: { select: { id: true, code: true, description: true, group: true } } } satisfies Prisma.DocumentVersionInclude;

const docListInclude = {
  type: { select: { id: true, code: true, name: true } },
  workItem: { select: { id: true, code: true, name: true } },
  owner: { select: { id: true, fullName: true } },
  scopes: { include: { productType: { select: { id: true, code: true } } } },
} satisfies Prisma.DocumentInclude;

function overdueWhere(project: { signWaitDays: number | null; approvalWaitDays: number | null }): Prisma.DocumentWhereInput {
  const now = Date.now();
  const or: Prisma.DocumentWhereInput[] = [];
  if (project.signWaitDays) or.push({ latestStatus: 'UNSIGNED', latestStatusAt: { lt: new Date(now - project.signWaitDays * 86_400_000) } });
  if (project.approvalWaitDays) or.push({ latestStatus: 'SUBMITTED', latestStatusAt: { lt: new Date(now - project.approvalWaitDays * 86_400_000) } });
  return or.length ? { OR: or } : { id: '__none__' };
}

/** Có bản hiệu lực và đang xử lý một revision mới hơn. */
const revisingWhere: Prisma.DocumentWhereInput = {
  currentVersionId: { not: null },
  latestStatus: { in: ['UNSIGNED', 'SIGNED', 'SUBMITTED', 'REJECTED'] },
};

export function documentWhere(req: Request): Prisma.DocumentWhereInput {
  const project = req.ctx!.project;
  const search = q(req, 'search');
  const blockId = q(req, 'blockId');
  const status = q(req, 'status');
  const group = q(req, 'approvalGroup');
  const and: Prisma.DocumentWhereInput[] = [];
  if (search) and.push({ OR: [{ code: { contains: search, mode: 'insensitive' } }, { name: { contains: search, mode: 'insensitive' } }] });
  if (blockId) and.push({ OR: [{ blockIds: { has: blockId } }, { blockIds: { isEmpty: true } }] });
  if (q(req, 'overdue') === 'true') and.push(overdueWhere(project));
  if (q(req, 'productTypeId')) and.push({ scopes: { some: { productTypeId: q(req, 'productTypeId') } } });
  const created = dateRange(parseReportFilter(req.query as Record<string, unknown>));
  if (created) and.push({ createdAt: created });
  return {
    projectId: project.id,
    ...(q(req, 'includeVoided') === 'true' ? {} : { voidedAt: null }),
    ...(q(req, 'typeId') ? { typeId: q(req, 'typeId') } : {}),
    ...(q(req, 'workItemId') ? { workItemId: q(req, 'workItemId') } : {}),
    ...(status ? { latestStatus: status as DocumentStatus } : {}),
    // Mã duyệt lọc theo revision hiệu lực (bản đang dùng được cho thi công)
    ...(group ? { currentGroup: group as ApprovalGroup } : {}),
    ...(q(req, 'effective') === 'true' ? { currentVersionId: { not: null } } : {}),
    ...(q(req, 'effective') === 'false' ? { currentVersionId: null } : {}),
    ...(q(req, 'revising') === 'true' ? revisingWhere : {}),
    ...(q(req, 'ownerId') ? { ownerId: q(req, 'ownerId') } : {}),
    ...(and.length ? { AND: and } : {}),
  };
}

documentsRouter.get('/documents', async (req, res) => {
  const { skip, take, page, pageSize } = pagination(req);
  const where = documentWhere(req);
  const project = req.ctx!.project;
  const [items, total] = await Promise.all([
    prisma.document.findMany({ where, include: docListInclude, orderBy: [{ updatedAt: 'desc' }], skip, take }),
    prisma.document.count({ where }),
  ]);
  res.json({
    items: items.map((d) => ({ ...d, overdue: overdueKind({ status: d.latestStatus, statusAt: d.latestStatusAt }, project) })),
    total,
    page,
    pageSize,
  });
});

/**
 * Thống kê hồ sơ cho Dashboard (mục 8). Mỗi hồ sơ rơi vào đúng một nhóm:
 *  - có revision hiệu lực → Đã ký duyệt A hoặc B (theo bản hiệu lực);
 *  - chưa có revision hiệu lực → theo trạng thái revision mới nhất.
 * "Đang lập revision mới" là chỉ số phụ: có bản hiệu lực và đang xử lý revision mới hơn.
 */
export async function documentStats(projectId: string, project: { signWaitDays: number | null; approvalWaitDays: number | null }, f: ReportFilter = {}) {
  const created = dateRange(f);
  const base: Prisma.DocumentWhereInput = {
    projectId,
    voidedAt: null,
    ...(f.blockId ? { OR: [{ blockIds: { has: f.blockId } }, { blockIds: { isEmpty: true } }] } : {}),
    ...(f.workItemId ? { workItemId: f.workItemId } : {}),
    ...(created ? { createdAt: created } : {}),
  };
  const [byStatus, approvedA, approvedB, revising, overdue, total] = await Promise.all([
    prisma.document.groupBy({ by: ['latestStatus'], where: { ...base, currentVersionId: null }, _count: true }),
    prisma.document.count({ where: { ...base, currentGroup: 'APPROVED' } }),
    prisma.document.count({ where: { ...base, currentGroup: 'APPROVED_WITH_COMMENTS' } }),
    prisma.document.count({ where: { ...base, ...revisingWhere } }),
    prisma.document.count({ where: { ...base, ...overdueWhere(project) } }),
    prisma.document.count({ where: base }),
  ]);
  const s = Object.fromEntries(byStatus.map((r) => [r.latestStatus ?? 'NONE', r._count]));
  return { total, byStatus: s, approvedA, approvedB, revising, overdue };
}

/** Danh sách revision Đã ký duyệt để phiếu nghiệm thu chọn (giai đoạn 3–4). */
documentsRouter.get('/approved-versions', async (req, res) => {
  const typeCodes = q(req, 'typeCodes')?.split(',').map((s) => s.trim()).filter(Boolean);
  const search = q(req, 'search');
  const items = await prisma.documentVersion.findMany({
    where: {
      projectId: req.ctx!.project.id,
      status: 'APPROVED',
      approvalGroup: { in: ['APPROVED', 'APPROVED_WITH_COMMENTS'] },
      document: {
        voidedAt: null,
        ...(typeCodes?.length ? { type: { code: { in: typeCodes } } } : {}),
        ...(search ? { OR: [{ code: { contains: search, mode: 'insensitive' } }, { name: { contains: search, mode: 'insensitive' } }] } : {}),
      },
    },
    include: { ...versionInclude, document: { select: { id: true, code: true, name: true, type: { select: { code: true, name: true } } } } },
    orderBy: { document: { code: 'asc' } },
    take: 200,
  });
  res.json({ items });
});

// ───────── Tạo / sửa / xoá hồ sơ ─────────

const scopeSchema = z.object({
  productTypeId: optionalString,
  materialTypeId: optionalString,
  materialCode: optionalString,
  supplierId: optionalString,
});

const docSchema = z.object({
  code: z.string().trim().min(1, 'Nhập mã hồ sơ').max(80),
  name: z.string().trim().min(1, 'Nhập tên hồ sơ'),
  typeId: z.string().uuid('Chọn loại hồ sơ'),
  workItemId: optionalString,
  blockIds: z.array(z.string().uuid()).default([]),
  ownerId: optionalString,
  note: optionalString,
  scopes: z.array(scopeSchema).default([]),
});

const firstRevisionSchema = z.object({
  revision: z.string().trim().min(1, 'Nhập revision').max(20).default('00'),
  responsibleName: optionalString,
  statusNote: optionalString,
});

async function validateDocRefs(req: Request, data: Partial<z.infer<typeof docSchema>>) {
  const projectId = req.ctx!.project.id;
  if (data.typeId) {
    const t = await prisma.category.findUnique({ where: { id: data.typeId } });
    if (!t || t.type !== 'DOCUMENT_TYPE') throw badRequest('Loại hồ sơ không hợp lệ');
  }
  if (data.workItemId) {
    const w = await prisma.category.findUnique({ where: { id: data.workItemId } });
    if (!w || w.type !== 'WORK_ITEM') throw badRequest('Hạng mục không hợp lệ');
  }
  if (data.blockIds?.length) {
    const n = await prisma.block.count({ where: { projectId, id: { in: data.blockIds } } });
    if (n !== data.blockIds.length) throw badRequest('Block không thuộc dự án');
  }
  if (data.ownerId) {
    const m = await prisma.projectMember.findFirst({ where: { projectId, userId: data.ownerId, active: true } });
    if (!m) throw badRequest('Người phụ trách phải là thành viên dự án');
  }
  for (const s of data.scopes ?? []) {
    if (s.productTypeId && !(await prisma.productType.findFirst({ where: { id: s.productTypeId, projectId } }))) throw badRequest('Mã sản phẩm không thuộc dự án');
    if (s.materialTypeId) {
      const c = await prisma.category.findUnique({ where: { id: s.materialTypeId } });
      if (!c || c.type !== 'MATERIAL_TYPE') throw badRequest('Loại vật tư không hợp lệ');
    }
    if (s.supplierId) {
      const o = await prisma.organization.findUnique({ where: { id: s.supplierId } });
      if (!o || o.type !== 'SUPPLIER') throw badRequest('Nhà cung cấp không hợp lệ');
    }
  }
}

const cleanScopes = (scopes: z.infer<typeof scopeSchema>[]) =>
  scopes
    .filter((s) => s.productTypeId || s.materialTypeId || s.materialCode || s.supplierId)
    .map((s) => ({ productTypeId: s.productTypeId ?? null, materialTypeId: s.materialTypeId ?? null, materialCode: s.materialCode ?? null, supplierId: s.supplierId ?? null }));

documentsRouter.post('/documents', requirePerm('DOCUMENT_EDIT'), async (req, res) => {
  const data = docSchema.parse(req.body);
  const rev = firstRevisionSchema.parse(req.body.firstRevision ?? {});
  await validateDocRefs(req, data);
  const projectId = req.ctx!.project.id;
  const userId = req.user!.id;
  const doc = await prisma.$transaction(async (tx) => {
    const { scopes, ...rest } = data;
    const d = await tx.document.create({
      data: { ...rest, code: rest.code.toUpperCase(), projectId, ownerId: rest.ownerId ?? userId, createdById: userId, updatedById: userId, scopes: { create: cleanScopes(scopes) } },
    });
    const v = await tx.documentVersion.create({
      data: { projectId, documentId: d.id, revision: rev.revision.toUpperCase(), revisionIndex: 0, preparedById: d.ownerId, responsibleName: rev.responsibleName, statusNote: rev.statusNote, createdById: userId, updatedById: userId },
    });
    await recordStatusChange(req, { projectId, entityType: 'document_version', entityId: v.id, field: 'status', from: null, to: 'UNSIGNED', note: 'Tạo hồ sơ' }, tx);
    await syncDocument(tx, d.id);
    await logActivity(req, { action: 'CREATE', entityType: 'document', entityId: d.id, summary: `Tạo hồ sơ ${d.code} Rev.${v.revision}`, after: { ...data, revision: rev.revision } }, tx);
    return d;
  });
  res.status(201).json(doc);
});

documentsRouter.get('/documents/:id', async (req, res) => {
  const projectId = req.ctx!.project.id;
  const doc = await prisma.document.findFirst({
    where: { id: param(req, 'id'), projectId },
    include: {
      ...docListInclude,
      scopes: { include: { productType: { select: { id: true, code: true } }, materialType: { select: { id: true, name: true } }, supplier: { select: { id: true, name: true } } } },
      versions: { include: versionInclude, orderBy: { revisionIndex: 'desc' } },
    },
  });
  if (!doc) throw notFound('Không tìm thấy hồ sơ');
  const versionIds = doc.versions.map((v) => v.id);
  const [signatures, references, blocks] = await Promise.all([
    prisma.signature.findMany({ where: { entityType: 'document_version', entityId: { in: versionIds } }, orderBy: { signedAt: 'asc' } }),
    prisma.documentReference.findMany({ where: { documentVersionId: { in: versionIds } }, orderBy: { createdAt: 'desc' } }),
    prisma.block.findMany({ where: { id: { in: doc.blockIds } }, select: { id: true, code: true } }),
  ]);
  const project = req.ctx!.project;
  res.json({
    document: { ...doc, blocks, overdue: overdueKind({ status: doc.latestStatus, statusAt: doc.latestStatusAt }, project) },
    signatures,
    references,
    canCreateRevision: canCreateRevision(doc.versions[0] ?? null),
    nextRevision: doc.versions[0] ? nextRevisionLabel(doc.versions[0].revision) : '00',
    signRoles: SIGN_ROLES,
  });
});

documentsRouter.put('/documents/:id', requirePerm('DOCUMENT_EDIT'), async (req, res) => {
  const id = param(req, 'id');
  const data = docSchema.partial().parse(req.body);
  const before = await prisma.document.findFirst({ where: { id, projectId: req.ctx!.project.id, voidedAt: null }, include: { scopes: true } });
  if (!before) throw notFound();
  await validateDocRefs(req, data);
  const changesCode = data.code !== undefined && data.code.toUpperCase() !== before.code;
  const changesType = data.typeId !== undefined && data.typeId !== before.typeId;
  if (changesCode || changesType) {
    // Mã và loại hồ sơ quyết định hồ sơ được tham chiếu ở đâu — khoá khi đã ký
    const signed = await prisma.documentVersion.count({ where: { documentId: id, status: { not: 'UNSIGNED' } } });
    if (signed > 0) throw conflict(`Hồ sơ đã ký, không được đổi ${changesCode ? 'mã hồ sơ' : 'loại hồ sơ'}`);
  }
  const { scopes, ...rest } = data;
  const doc = await prisma.$transaction(async (tx) => {
    if (scopes) {
      await tx.documentScope.deleteMany({ where: { documentId: id } });
      await tx.documentScope.createMany({ data: cleanScopes(scopes).map((s) => ({ ...s, documentId: id })) });
    }
    const d = await tx.document.update({ where: { id }, data: { ...rest, code: rest.code?.toUpperCase(), updatedById: req.user!.id } });
    await logActivity(req, { action: 'UPDATE', entityType: 'document', entityId: id, summary: `Sửa thông tin hồ sơ ${d.code}`, before, after: data }, tx);
    return d;
  });
  res.json(doc);
});

/** Xoá hồ sơ: chỉ khi chưa từng có chữ ký (mọi revision Chưa ký). Hồ sơ đã ký chỉ được huỷ. */
documentsRouter.delete('/documents/:id', async (req, res) => {
  const id = param(req, 'id');
  const ctx = req.ctx!;
  const doc = await prisma.document.findFirst({ where: { id, projectId: ctx.project.id }, include: { versions: true } });
  if (!doc) throw notFound();
  if (!ctx.can('DELETE_UNSIGNED', doc.createdById)) throw forbidden('Chỉ Admin hoặc người tạo được xoá hồ sơ chưa ký');
  const ids = doc.versions.map((v) => v.id);
  const [signatures, refs] = await Promise.all([
    prisma.signature.count({ where: { entityType: 'document_version', entityId: { in: ids } } }),
    prisma.documentReference.count({ where: { documentVersionId: { in: ids } } }),
  ]);
  if (doc.versions.some((v) => v.status !== 'UNSIGNED') || signatures > 0) throw conflict('Hồ sơ đã có chữ ký, chỉ được huỷ (có lý do), không được xoá');
  if (refs > 0) throw conflict('Hồ sơ đang được tham chiếu, không được xoá');
  await prisma.$transaction(async (tx) => {
    await tx.attachment.updateMany({ where: { entityType: 'document_version', entityId: { in: ids }, voidedAt: null }, data: { voidedAt: new Date(), voidReason: 'Xoá hồ sơ chưa ký' } });
    await tx.document.delete({ where: { id } });
    await logActivity(req, { action: 'DELETE', entityType: 'document', entityId: id, summary: `Xoá hồ sơ chưa ký ${doc.code}`, before: doc }, tx);
  });
  res.json({ ok: true });
});

// ───────── Revision ─────────

documentsRouter.post('/documents/:id/revisions', requirePerm('DOCUMENT_EDIT'), async (req, res) => {
  const id = param(req, 'id');
  const projectId = req.ctx!.project.id;
  const doc = await prisma.document.findFirst({ where: { id, projectId, voidedAt: null }, include: { versions: { orderBy: { revisionIndex: 'desc' }, take: 1 } } });
  if (!doc) throw notFound();
  const latest = doc.versions[0];
  const reason = canCreateRevision(latest ?? null);
  if (reason) throw blocked('Chưa thể lập revision mới', [{ code: 'revisionNotAllowed', message: reason }]);
  const body = firstRevisionSchema.partial().parse(req.body);
  const revision = (body.revision ?? nextRevisionLabel(latest.revision)).toUpperCase();
  const exists = await prisma.documentVersion.findUnique({ where: { documentId_revision: { documentId: id, revision } } });
  if (exists) throw conflict(`Revision ${revision} đã tồn tại`);
  const v = await prisma.$transaction(async (tx) => {
    const created = await tx.documentVersion.create({
      data: {
        projectId,
        documentId: id,
        revision,
        revisionIndex: latest.revisionIndex + 1,
        preparedById: doc.ownerId,
        responsibleName: body.responsibleName ?? latest.responsibleName,
        statusNote: body.statusNote,
        createdById: req.user!.id,
        updatedById: req.user!.id,
      },
    });
    await recordStatusChange(
      req,
      { projectId, entityType: 'document_version', entityId: created.id, field: 'status', from: null, to: 'UNSIGNED', note: `Lập revision mới từ Rev.${latest.revision} (${STATUS_LABEL[latest.status]})` },
      tx,
    );
    await syncDocument(tx, id);
    await logActivity(req, { action: 'CREATE', entityType: 'document_version', entityId: created.id, summary: `Lập Rev.${revision} cho hồ sơ ${doc.code}` }, tx);
    return created;
  });
  res.status(201).json(v);
});

const versionEditSchema = z.object({
  revision: z.string().trim().min(1).max(20).optional(),
  responsibleName: optionalString,
  statusNote: optionalString,
  responseStatus: optionalString,
  transmittalNo: optionalString,
});

documentsRouter.put('/document-versions/:vid', requirePerm('DOCUMENT_EDIT'), async (req, res) => {
  const vid = param(req, 'vid');
  const data = versionEditSchema.parse(req.body);
  const before = await prisma.documentVersion.findFirst({ where: { id: vid, projectId: req.ctx!.project.id } });
  if (!before) throw notFound();
  if (['SUPERSEDED', 'VOIDED'].includes(before.status)) throw conflict('Revision đã thay thế hoặc đã huỷ, không được sửa');
  if (data.revision && data.revision.toUpperCase() !== before.revision && before.status !== 'UNSIGNED') throw conflict('Chỉ đổi số revision khi còn Chưa ký');
  const v = await prisma.$transaction(async (tx) => {
    const u = await tx.documentVersion.update({ where: { id: vid }, data: { ...data, revision: data.revision?.toUpperCase(), updatedById: req.user!.id } });
    await syncDocument(tx, before.documentId);
    await logActivity(req, { action: 'UPDATE', entityType: 'document_version', entityId: vid, summary: `Sửa thông tin Rev.${u.revision}`, before, after: data }, tx);
    return u;
  });
  res.json(v);
});

// ───────── Chuyển trạng thái ─────────

const transitionSchema = z.object({
  action: z.enum(['SIGN', 'SUBMIT', 'APPROVE', 'REJECT', 'VOID', 'CORRECT']),
  // Đã ký
  signerName: optionalString,
  signerRole: optionalString,
  signerOrganization: optionalString,
  signerUserId: optionalString,
  signMethod: z.enum(['WET_SCAN', 'IN_SYSTEM']).optional(),
  signedAt: optionalDate,
  // Trình duyệt
  submittedAt: optionalDate,
  submittedTo: optionalString,
  submittedVersion: optionalString,
  transmittalNo: optionalString,
  // Phản hồi
  approvalCodeId: optionalString,
  approverName: optionalString,
  approvedAt: optionalDate,
  approvalComments: optionalString,
  rejectedByName: optionalString,
  rejectedAt: optionalDate,
  rejectionNote: optionalString,
  // Huỷ / sửa nhầm
  reason: optionalString,
  confirm: z.boolean().optional(),
});

/**
 * Ghi file vào kho TRƯỚC khi mở transaction (không giữ transaction trong lúc ghi đĩa);
 * nếu transaction lỗi thì gọi removeStored để không để lại file mồ côi.
 */
async function storeFiles(files: Express.Multer.File[]) {
  const out: { file: Express.Multer.File; key: string }[] = [];
  try {
    for (const file of files) out.push({ file, key: await storage.put(file.buffer, file.originalname) });
  } catch (e) {
    await removeStored(out);
    throw e;
  }
  return out;
}

async function removeStored(stored: { key: string }[]) {
  await Promise.all(stored.map((s) => storage.remove(s.key).catch(() => undefined)));
}

/** Đọc dữ liệu JSON gửi kèm file (trường "payload" của multipart) hoặc body JSON thường. */
function parsePayload(req: Request): unknown {
  if (typeof req.body?.payload !== 'string') return req.body;
  try {
    return JSON.parse(req.body.payload);
  } catch {
    throw badRequest('Dữ liệu gửi lên không phải JSON hợp lệ');
  }
}

/**
 * Chặn sớm trước khi nhận file: người không có quyền chuyển trạng thái nào thì không được tải file lên server.
 * Quyền cụ thể theo từng thao tác vẫn được kiểm tra lại sau khi đọc payload.
 */
function requireAnyTransitionPermission(req: Request, _res: unknown, next: () => void) {
  const ctx = req.ctx!;
  if (!(['DOCUMENT_EDIT', 'DOCUMENT_SIGN', 'VOID_SIGNED', 'STATUS_CORRECTION'] as const).some((a) => ctx.can(a))) throw forbidden();
  next();
}

const FILE_KIND: Record<DocumentAction, string> ={ SIGN: 'SIGNED', SUBMIT: 'OTHER', APPROVE: 'APPROVED', REJECT: 'COMMENT', VOID: 'OTHER', CORRECT: 'OTHER' };

documentsRouter.post('/document-versions/:vid/transition', requireAnyTransitionPermission, formOnly, async (req, res) => {
  const vid = param(req, 'vid');
  const ctx = req.ctx!;
  const projectId = ctx.project.id;
  const input = transitionSchema.parse(parsePayload(req));
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  for (const f of files) {
    if (!ALLOWED_EXT.has(path.extname(f.originalname).toLowerCase()) || !ALLOWED_MIME.has(f.mimetype)) throw badRequest(`Định dạng không được hỗ trợ: ${f.originalname}`);
  }

  const v = await prisma.documentVersion.findFirst({ where: { id: vid, projectId }, include: { document: true } });
  if (!v) throw notFound('Không tìm thấy revision');
  if (v.document.voidedAt) throw conflict('Hồ sơ đã bị huỷ');
  const action = input.action as DocumentAction;
  const to = targetStatus(action, v.status);
  if (!to) {
    throw blocked(`Không được phép chuyển: "${STATUS_LABEL[v.status]}" → thao tác ${action}`, [
      { code: 'invalidTransition', message: `Trạng thái hiện tại "${STATUS_LABEL[v.status]}" không cho phép thao tác này theo bảng chuyển trạng thái` },
    ]);
  }
  ctx.require(permissionFor(action));

  // Mã duyệt → nhóm
  let approvalGroup: ApprovalGroup | null = null;
  let approvalCode: { id: string; code: string; group: ApprovalGroup } | null = null;
  if ((action === 'APPROVE' || action === 'REJECT') && input.approvalCodeId) {
    const c = await prisma.approvalCode.findFirst({ where: { id: input.approvalCodeId, projectId, active: true } });
    if (!c) throw badRequest('Mã duyệt không hợp lệ hoặc đã ngừng sử dụng');
    approvalCode = c;
    approvalGroup = c.group;
  }
  const missing = missingForAction(action, {
    ...input,
    submittedVersion: input.submittedVersion ?? (action === 'SUBMIT' ? v.revision : undefined),
    approvalGroup,
  });
  if (missing.length) throw blocked('Chưa đủ điều kiện chuyển trạng thái', missing);

  // Đã có revision mới hơn (chưa huỷ) thì revision này đã "đóng":
  //  - không sửa nhầm (tránh mở lại revision cũ song song với revision mới);
  //  - không ghi nhận duyệt (revision cũ không được thay thế revision mới hơn).
  if (action === 'CORRECT' || action === 'APPROVE') {
    const newer = await prisma.documentVersion.findFirst({
      where: { documentId: v.documentId, revisionIndex: { gt: v.revisionIndex }, status: { not: 'VOIDED' } },
      orderBy: { revisionIndex: 'desc' },
    });
    if (newer) {
      throw blocked('Đã có revision mới hơn', [
        {
          code: 'newerRevision',
          message: `Đã có Rev.${newer.revision} (${STATUS_LABEL[newer.status]}). Huỷ revision mới hơn trước khi ${action === 'CORRECT' ? 'sửa nhầm' : 'ghi nhận duyệt'} Rev.${v.revision}`,
          link: `/documents/${v.documentId}`,
        },
      ]);
    }
  }

  // Huỷ revision đang được phiếu tham chiếu → cảnh báo danh sách phiếu bị ảnh hưởng
  if (action === 'VOID') {
    const refs = await prisma.documentReference.findMany({ where: { documentVersionId: vid } });
    if (refs.length && !input.confirm) {
      throw conflict(`Revision đang được ${refs.length} phiếu tham chiếu. Xác nhận lại để huỷ.`, { references: refs, needConfirm: true });
    }
  }

  const userId = req.user!.id;
  const stored = await storeFiles(files);
  const result = await prisma
    .$transaction(async (tx) => {
    const now = new Date();
    // Khoá lạc quan: chỉ chuyển khi trạng thái vẫn đúng như lúc kiểm tra.
    // Yêu cầu gửi trùng / hai người thao tác cùng lúc → yêu cầu sau bị từ chối, không ghi hai lần.
    const guard = await tx.documentVersion.updateMany({ where: { id: vid, status: v.status }, data: { status: to, statusAt: now, updatedById: userId } });
    if (guard.count === 0) throw conflict('Revision vừa được người khác cập nhật. Vui lòng tải lại trang để xem trạng thái mới nhất.');

    const attachments = [];
    for (const s of stored) {
      attachments.push(
        await tx.attachment.create({
          data: { projectId, entityType: 'document_version', entityId: vid, kind: FILE_KIND[action], fileName: s.file.originalname, mimeType: s.file.mimetype, size: s.file.size, storageKey: s.key, createdById: userId },
        }),
      );
    }
    const firstFile = attachments[0]?.id ?? null;
    const data: Prisma.DocumentVersionUpdateInput = { updatedById: userId };
    let note: string | null = null;

    switch (action) {
      case 'SIGN':
        Object.assign(data, { signedAt: input.signedAt, signerName: input.signerName, signerRole: input.signerRole });
        await tx.signature.create({
          data: {
            projectId,
            entityType: 'document_version',
            entityId: vid,
            signerName: input.signerName!,
            signerUserId: input.signerUserId ?? null,
            organization: input.signerOrganization ?? null,
            signRole: input.signerRole!,
            signedAt: input.signedAt!,
            method: input.signMethod ?? 'WET_SCAN',
            attachmentId: firstFile,
            recordedById: userId,
          },
        });
        note = `Ký: ${input.signerName} (${SIGN_ROLES[input.signerRole!] ?? input.signerRole})${files.length ? '' : ' — chưa đính file đã ký'}`;
        break;
      case 'SUBMIT':
        Object.assign(data, {
          submittedAt: input.submittedAt,
          submittedTo: input.submittedTo,
          submittedByName: req.user!.fullName,
          submittedVersion: input.submittedVersion ?? v.revision,
          transmittalNo: input.transmittalNo,
          responseStatus: 'Chờ phản hồi',
        });
        note = `Trình ${input.submittedTo}${input.transmittalNo ? `, transmittal ${input.transmittalNo}` : ''}`;
        break;
      case 'APPROVE':
        Object.assign(data, {
          approvalCode: { connect: { id: approvalCode!.id } },
          approvalGroup,
          approvedAt: input.approvedAt,
          approverName: input.approverName,
          approvalComments: input.approvalComments,
          responseStatus: `Đã phản hồi: mã ${approvalCode!.code}`,
        });
        note = `Mã duyệt ${approvalCode!.code}${input.approvalComments ? ` — ý kiến: ${input.approvalComments}` : ''}`;
        break;
      case 'REJECT':
        Object.assign(data, {
          ...(approvalCode ? { approvalCode: { connect: { id: approvalCode.id } }, approvalGroup } : {}),
          rejectedAt: input.rejectedAt,
          rejectedByName: input.rejectedByName,
          rejectionNote: input.rejectionNote,
          responseStatus: `Bị trả về${approvalCode ? ` (mã ${approvalCode.code})` : ''}`,
        });
        note = input.rejectionNote ?? 'Bị trả về';
        break;
      case 'VOID':
        Object.assign(data, { voidedAt: now, voidReason: input.reason, voidedById: userId, statusBeforeVoid: v.status });
        note = `Huỷ: ${input.reason}`;
        break;
      case 'CORRECT':
        note = `Sửa nhầm: ${input.reason}`;
        // Xoá dữ liệu của bước bị lùi để không hiển thị như còn hiệu lực; giá trị cũ vẫn nằm trong lịch sử/nhật ký.
        if (v.status === 'SIGNED') {
          Object.assign(data, { signedAt: null, signerName: null, signerRole: null });
          await tx.signature.updateMany({
            where: { entityType: 'document_version', entityId: vid, voidedAt: null },
            data: { voidedAt: now, voidReason: `Sửa nhầm trạng thái: ${input.reason}` },
          });
        }
        if (v.status === 'SUBMITTED') {
          Object.assign(data, { submittedAt: null, submittedTo: null, submittedByName: null, submittedVersion: null, transmittalNo: null, responseStatus: null });
        }
        if (v.status === 'APPROVED') {
          Object.assign(data, { approvalCode: { disconnect: true }, approvalGroup: null, approvedAt: null, approverName: null, approvalComments: null, responseStatus: 'Chờ phản hồi' });
        }
        if (v.status === 'REJECTED') {
          Object.assign(data, { approvalCode: { disconnect: true }, approvalGroup: null, rejectedAt: null, rejectedByName: null, rejectionNote: null, responseStatus: 'Chờ phản hồi' });
        }
        break;
    }

    const updated = await tx.documentVersion.update({ where: { id: vid }, data });
    await recordStatusChange(
      req,
      { projectId, entityType: 'document_version', entityId: vid, field: 'status', from: v.status, to, note, attachmentId: firstFile, isCorrection: action === 'CORRECT' },
      tx,
    );

    const affected: string[] = [];
    // Ngoại lệ tự động duy nhất: revision cũ Đã ký duyệt → Đã thay thế
    if (action === 'APPROVE') {
      // Chỉ thay thế revision CŨ hơn — không bao giờ thay thế revision mới hơn
      const olds = await tx.documentVersion.findMany({ where: { documentId: v.documentId, status: 'APPROVED', revisionIndex: { lt: v.revisionIndex } } });
      for (const o of olds) {
        await tx.documentVersion.update({ where: { id: o.id }, data: { status: 'SUPERSEDED', statusAt: now, supersededById: vid, supersededAt: now } });
        await tx.approvalHistory.create({
          data: { projectId, entityType: 'document_version', entityId: o.id, field: 'status', fromStatus: 'APPROVED', toStatus: 'SUPERSEDED', userName: 'Hệ thống', role: 'SYSTEM', note: `Thay thế bởi Rev.${v.revision}` },
        });
        affected.push(o.id);
      }
      if (affected.length) {
        const openRefs = await tx.documentReference.findMany({ where: { documentVersionId: { in: affected }, isOpen: true } });
        await notify(tx, [v.document.ownerId, ...openRefs.map((r) => r.createdById)], {
          projectId,
          type: 'SUPERSEDED',
          entityType: 'document',
          entityId: v.documentId,
          link: `/documents/${v.documentId}`,
          message: `Hồ sơ ${v.document.code}: Rev.${v.revision} đã được ký duyệt, revision cũ chuyển Đã thay thế${openRefs.length ? ` — ${openRefs.length} phiếu đang mở còn tham chiếu revision cũ` : ''}`,
        });
      } else {
        await notify(tx, [v.document.ownerId].filter((u) => u !== userId), {
          projectId,
          type: 'APPROVED',
          entityType: 'document',
          entityId: v.documentId,
          link: `/documents/${v.documentId}`,
          message: `Hồ sơ ${v.document.code} Rev.${v.revision} đã được ký duyệt (mã ${approvalCode!.code})`,
        });
      }
    }
    // Sửa nhầm Đã ký duyệt → khôi phục revision đã bị thay thế bởi revision này
    if (action === 'CORRECT' && v.status === 'APPROVED') {
      const restored = await tx.documentVersion.findMany({ where: { supersededById: vid } });
      for (const r of restored) {
        await tx.documentVersion.update({ where: { id: r.id }, data: { status: 'APPROVED', statusAt: now, supersededById: null, supersededAt: null } });
        await recordStatusChange(req, { projectId, entityType: 'document_version', entityId: r.id, field: 'status', from: 'SUPERSEDED', to: 'APPROVED', note: `Khôi phục do sửa nhầm Rev.${v.revision}`, isCorrection: true }, tx);
      }
    }
    if (action === 'REJECT') {
      await notify(tx, [v.document.ownerId].filter((u) => u !== userId), {
        projectId,
        type: 'REJECTED',
        entityType: 'document',
        entityId: v.documentId,
        link: `/documents/${v.documentId}`,
        message: `Hồ sơ ${v.document.code} Rev.${v.revision} bị trả về, cần lập revision mới`,
      });
    }

    await syncDocument(tx, v.documentId);
    await logActivity(
      req,
      {
        action: action === 'SIGN' ? 'SIGN' : action === 'VOID' ? 'VOID' : 'STATUS',
        entityType: 'document_version',
        entityId: vid,
        summary: `${v.document.code} Rev.${v.revision}: ${STATUS_LABEL[v.status]} → ${STATUS_LABEL[to]}${action === 'CORRECT' ? ' (sửa nhầm)' : ''}`,
        // Sửa nhầm: lưu toàn bộ giá trị trước khi xoá để truy xuất được
        before: action === 'CORRECT' ? { ...v, document: undefined } : { status: v.status },
        after: { status: to, ...input },
      },
      tx,
    );
    return { version: updated, superseded: affected };
    })
    .catch(async (e) => {
      await removeStored(stored);
      throw e;
    });
  res.json(result);
});

// ───────── Chữ ký bổ sung, lịch sử, tham chiếu ─────────

const signatureSchema = z.object({
  signerName: z.string().trim().min(1, 'Nhập người ký'),
  signerUserId: optionalString,
  organization: optionalString,
  signRole: z.string().trim().min(1, 'Chọn vai trò ký'),
  signedAt: optionalDate,
  method: z.enum(['WET_SCAN', 'IN_SYSTEM']).default('WET_SCAN'),
  note: optionalString,
});

documentsRouter.post('/document-versions/:vid/signatures', requirePerm('DOCUMENT_SIGN'), formOnly, async (req, res) => {
  const vid = param(req, 'vid');
  const projectId = req.ctx!.project.id;
  const data = signatureSchema.parse(parsePayload(req));
  if (!data.signedAt) throw badRequest('Nhập ngày ký');
  const v = await prisma.documentVersion.findFirst({ where: { id: vid, projectId }, include: { document: true } });
  if (!v) throw notFound();
  if (v.document.voidedAt) throw conflict('Hồ sơ đã bị huỷ');
  if (['UNSIGNED', 'VOIDED', 'SUPERSEDED'].includes(v.status)) throw conflict('Chỉ bổ sung chữ ký cho revision đã ký và còn hiệu lực xử lý');
  const f = req.file;
  if (f && (!ALLOWED_EXT.has(path.extname(f.originalname).toLowerCase()) || !ALLOWED_MIME.has(f.mimetype))) throw badRequest('Định dạng file không được hỗ trợ');
  const stored = await storeFiles(f ? [f] : []);
  const sig = await prisma.$transaction(async (tx) => {
    let attachmentId: string | null = null;
    if (stored[0]) {
      const s = stored[0];
      attachmentId = (
        await tx.attachment.create({ data: { projectId, entityType: 'document_version', entityId: vid, kind: 'SIGNED', fileName: s.file.originalname, mimeType: s.file.mimetype, size: s.file.size, storageKey: s.key, createdById: req.user!.id } })
      ).id;
    }
    const s = await tx.signature.create({
      data: { projectId, entityType: 'document_version', entityId: vid, signerName: data.signerName, signerUserId: data.signerUserId ?? null, organization: data.organization ?? null, signRole: data.signRole, signedAt: data.signedAt!, method: data.method, note: data.note ?? null, attachmentId, recordedById: req.user!.id },
    });
    await logActivity(req, { action: 'SIGN', entityType: 'document_version', entityId: vid, summary: `Ghi nhận chữ ký ${data.signerName} (${SIGN_ROLES[data.signRole] ?? data.signRole}) cho ${v.document.code} Rev.${v.revision}`, after: data }, tx);
    return s;
  }).catch(async (e) => {
    await removeStored(stored);
    throw e;
  });
  res.status(201).json(sig);
});

documentsRouter.get('/document-versions/:vid/history', async (req, res) => {
  const items = await prisma.approvalHistory.findMany({
    where: { projectId: req.ctx!.project.id, entityType: 'document_version', entityId: param(req, 'vid') },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ items });
});

/** Lịch sử phê duyệt toàn bộ revision của một hồ sơ. */
documentsRouter.get('/documents/:id/history', async (req, res) => {
  const projectId = req.ctx!.project.id;
  const versions = await prisma.documentVersion.findMany({ where: { documentId: param(req, 'id'), projectId }, select: { id: true, revision: true } });
  const rev = new Map(versions.map((v) => [v.id, v.revision]));
  const [history, activity] = await Promise.all([
    prisma.approvalHistory.findMany({ where: { projectId, entityType: 'document_version', entityId: { in: [...rev.keys()] } }, orderBy: { createdAt: 'desc' } }),
    prisma.activityLog.findMany({
      where: { projectId, OR: [{ entityType: 'document', entityId: param(req, 'id') }, { entityType: 'document_version', entityId: { in: [...rev.keys()] } }] },
      orderBy: { createdAt: 'desc' },
      take: 200,
    }),
  ]);
  res.json({ history: history.map((h) => ({ ...h, revision: rev.get(h.entityId) })), activity });
});
