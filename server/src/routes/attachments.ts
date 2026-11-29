import { Router } from 'express';
import path from 'node:path';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requirePerm } from '../middleware/auth.js';
import { logActivity } from '../lib/audit.js';
import { param, q } from '../lib/http.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { ALLOWED_EXT, ALLOWED_MIME, storage } from '../lib/storage.js';
import { memoryUpload } from '../lib/upload.js';

export const attachmentsRouter = Router({ mergeParams: true });

const upload = memoryUpload();

export const ATTACHMENT_KINDS = ['BEFORE', 'DURING', 'AFTER', 'DEFECT', 'AFTER_FIX', 'MINUTES', 'SIGNED', 'APPROVED', 'COMMENT', 'IMPORT', 'PHOTO', 'CO', 'CQ', 'FIELD_TEST', 'OTHER'] as const;

/** Đối tượng mà file được gắn vào phải thuộc dự án hiện tại. */
async function assertEntityInProject(projectId: string, entityType: string, entityId: string) {
  const finders: Record<string, () => Promise<unknown>> = {
    position: () => prisma.productPosition.findFirst({ where: { id: entityId, projectId } }),
    project: async () => (entityId === projectId ? { id: projectId } : null),
    document_version: () => prisma.documentVersion.findFirst({ where: { id: entityId, projectId } }),
    material_inspection: () => prisma.materialInspection.findFirst({ where: { id: entityId, projectId, voidedAt: null } }),
    material_line: () => prisma.materialInspectionLine.findFirst({ where: { id: entityId, projectId, inspection: { voidedAt: null } } }),
    installation_inspection: () => prisma.installationInspection.findFirst({ where: { id: entityId, projectId, voidedAt: null } }),
    inspection_round: () => prisma.inspectionRound.findFirst({ where: { id: entityId, projectId, inspection: { voidedAt: null } } }),
    inspection_item: () => prisma.inspectionItem.findFirst({ where: { id: entityId, round: { projectId, inspection: { voidedAt: null } } } }),
    defect: () => prisma.defect.findFirst({ where: { id: entityId, projectId, voidedAt: null } }),
  };
  const finder = finders[entityType];
  if (!finder) throw badRequest(`Loại đối tượng không hỗ trợ: ${entityType}`);
  if (!(await finder())) throw badRequest('Đối tượng không thuộc dự án');
}

const metaSchema = z.object({
  entityType: z.string().min(1),
  entityId: z.string().uuid(),
  kind: z.enum(ATTACHMENT_KINDS).default('OTHER'),
  takenAt: z.string().optional(),
  gpsLat: z.coerce.number().min(-90).max(90).optional(),
  gpsLng: z.coerce.number().min(-180).max(180).optional(),
});

attachmentsRouter.post('/attachments', requirePerm('UPLOAD'), upload.array('files', 20), async (req, res) => {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (files.length === 0) throw badRequest('Chọn file cần tải lên');
  const meta = metaSchema.parse(req.body);
  const projectId = req.ctx!.project.id;
  await assertEntityInProject(projectId, meta.entityType, meta.entityId);
  // "Bản đã ký" / "Bản đã duyệt" / "File nhập" chỉ sinh ra từ đúng bước nghiệp vụ, không tải lên tuỳ ý
  const workflowKinds = meta.entityType === 'document_version' ? ['SIGNED', 'APPROVED', 'COMMENT', 'IMPORT'] : ['SIGNED', 'APPROVED', 'IMPORT'];
  if (workflowKinds.includes(meta.kind)) {
    throw badRequest('Loại file này chỉ được đính kèm khi ghi nhận ký / ký duyệt, không tải lên riêng');
  }
  if (meta.kind === 'FIELD_TEST' && meta.entityType !== 'position') throw badRequest('Biên bản thử nghiệm hiện trường gắn với vị trí sản phẩm');
  if (meta.entityType === 'installation_inspection' && meta.kind !== 'PHOTO') req.ctx!.require('INSPECTION_CREATE');
  if (['CO', 'CQ'].includes(meta.kind) && meta.entityType !== 'material_line') throw badRequest('CO/CQ gắn với lô vật tư cụ thể (dòng vật tư) trên phiếu nghiệm thu');
  if (meta.entityType === 'material_line' || (meta.entityType === 'material_inspection' && meta.kind !== 'PHOTO')) req.ctx!.require('INSPECTION_CREATE');
  if (meta.entityType === 'document_version') {
    // File của hồ sơ: chỉ người quản lý hồ sơ; không đính thêm vào revision đã thay thế hoặc đã huỷ
    req.ctx!.require('DOCUMENT_EDIT');
    const v = await prisma.documentVersion.findUniqueOrThrow({ where: { id: meta.entityId } });
    if (v.status === 'SUPERSEDED' || v.status === 'VOIDED') throw badRequest('Revision đã thay thế hoặc đã huỷ, không đính thêm file');
  }
  for (const f of files) {
    const ext = path.extname(f.originalname).toLowerCase();
    if (!ALLOWED_EXT.has(ext) || !ALLOWED_MIME.has(f.mimetype)) throw badRequest(`Định dạng không được hỗ trợ: ${f.originalname}`);
  }
  const takenAt = meta.takenAt ? new Date(meta.takenAt) : undefined;
  const created = [];
  for (const f of files) {
    const key = await storage.put(f.buffer, f.originalname);
    const att = await prisma.attachment.create({
      data: {
        projectId,
        entityType: meta.entityType,
        entityId: meta.entityId,
        kind: meta.kind,
        fileName: f.originalname,
        mimeType: f.mimetype,
        size: f.size,
        storageKey: key,
        takenAt: takenAt && !Number.isNaN(takenAt.getTime()) ? takenAt : new Date(),
        gpsLat: meta.gpsLat,
        gpsLng: meta.gpsLng,
        createdById: req.user!.id,
      },
    });
    created.push(att);
  }
  await logActivity(req, {
    action: 'CREATE',
    entityType: 'attachment',
    entityId: meta.entityId,
    summary: `Tải lên ${files.length} file (${meta.kind}) cho ${meta.entityType}`,
    after: created.map((c) => ({ id: c.id, fileName: c.fileName })),
  });
  res.status(201).json({ items: created });
});

attachmentsRouter.get('/attachments', async (req, res) => {
  const entityType = q(req, 'entityType');
  const entityId = q(req, 'entityId');
  if (!entityType || !entityId) throw badRequest('Thiếu entityType/entityId');
  const items = await prisma.attachment.findMany({
    where: { projectId: req.ctx!.project.id, entityType, entityId, voidedAt: null },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ items });
});

/** Tải file — chỉ qua đường dẫn có kiểm tra quyền theo dự án. ?inline=1 để xem trước PDF/ảnh. */
attachmentsRouter.get('/attachments/:id/download', async (req, res) => {
  const att = await prisma.attachment.findFirst({ where: { id: param(req, 'id'), projectId: req.ctx!.project.id } });
  if (!att) throw notFound('Không tìm thấy file');
  const stream = await storage.get(att.storageKey).catch(() => {
    throw notFound('File không còn trong kho lưu trữ');
  });
  const inline = req.query.inline === '1' && (att.mimeType === 'application/pdf' || att.mimeType.startsWith('image/'));
  res.setHeader('Content-Type', att.mimeType);
  res.setHeader('Content-Length', String(att.size));
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(att.fileName)}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  stream.pipe(res);
});

/** File là minh chứng: không xoá cứng, chỉ huỷ có lý do (người tải lên hoặc người có quyền huỷ). */
attachmentsRouter.post('/attachments/:id/void', async (req, res) => {
  const { reason } = z.object({ reason: z.string().trim().min(3, 'Nhập lý do') }).parse(req.body);
  const ctx = req.ctx!;
  const att = await prisma.attachment.findFirst({ where: { id: param(req, 'id'), projectId: ctx.project.id, voidedAt: null } });
  if (!att) throw notFound();
  if (att.createdById !== req.user!.id && !ctx.can('VOID_SIGNED')) throw forbidden();
  // File là minh chứng của một bước chuyển trạng thái hoặc một chữ ký còn hiệu lực → không huỷ riêng lẻ.
  // Muốn thay đổi thì sửa nhầm / huỷ đúng bước đó (có lý do, có lịch sử).
  const [inHistory, inSignature] = await Promise.all([
    prisma.approvalHistory.count({ where: { attachmentId: att.id } }),
    prisma.signature.count({ where: { attachmentId: att.id, voidedAt: null } }),
  ]);
  const workflowFile = ['SIGNED', 'APPROVED'].includes(att.kind) || (att.entityType === 'document_version' && att.kind === 'COMMENT');
  if (inHistory > 0 || inSignature > 0 || workflowFile) {
    throw conflict('File là minh chứng của bước ký / ký duyệt, không được huỷ riêng. Hãy dùng thao tác sửa nhầm hoặc huỷ revision.');
  }
  const updated = await prisma.attachment.update({ where: { id: att.id }, data: { voidedAt: new Date(), voidReason: reason } });
  await logActivity(req, { action: 'VOID', entityType: 'attachment', entityId: att.id, summary: `Huỷ file ${att.fileName}: ${reason}` });
  res.json(updated);
});
