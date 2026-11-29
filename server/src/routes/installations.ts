import { Router, type Request } from 'express';
import { z } from 'zod';
import { ChecklistResultType, InstallationStage, type Prisma, type ProductPosition, type QualityStatus, type PositionSignStatus } from '@prisma/client';
import { prisma } from '../db.js';
import { requirePerm } from '../middleware/auth.js';
import { logActivity, recordStatusChange } from '../lib/audit.js';
import { optionalDate, optionalString, pagination, param, q } from '../lib/http.js';
import { badRequest, blocked, conflict, forbidden, notFound, type MissingCondition } from '../lib/errors.js';
import { formOnly } from '../lib/upload.js';
import { parsePayload, stageFiles } from '../lib/requestFiles.js';
import { assertReferenceableVersion, SIGN_ROLES } from '../lib/documents.js';
import { signStatusFrom } from '../lib/materialWorkflow.js';
import { RESOLVED_STATUSES } from '../lib/defectWorkflow.js';
import { openBlockingDefects, roundDefects } from './defects.js';
import { dateRange, positionScope, type ReportFilter } from '../lib/progress.js';
import {
  CRITERIA_SOURCE_TYPES,
  DRAWING_TYPES,
  METHOD_TYPES,
  QUALITY_LABEL,
  SIGN_RANK,
  STAGE_LABEL,
  STAGES_REQUIRING_DRAWING,
  STAGES_REQUIRING_TEMPLATE,
  eligibilityForStage,
  missingForRoundConclusion,
  missingForSubmit,
  signRolesFor,
  suggestFromMeasurement,
  validateTemplateItem,
} from '../lib/installationWorkflow.js';

export const installationsRouter = Router({ mergeParams: true });
type Tx = Prisma.TransactionClient;
const ENTITY = 'installation_inspection';
const link = (id: string) => `/inspections/installation/${id}`;
const positionLink = (id: string) => `/project/positions/${id}`;

// ═════════════════════ Tiện ích trạng thái vị trí ═════════════════════

/** Đổi trạng thái chất lượng của vị trí — có điều kiện (chống ghi trùng) + lịch sử. */
async function setQuality(req: Request, tx: Tx, p: { id: string; projectId: string; qualityStatus: QualityStatus }, to: QualityStatus, note?: string | null, isCorrection = false) {
  const r = await tx.productPosition.updateMany({ where: { id: p.id, qualityStatus: p.qualityStatus }, data: { qualityStatus: to, updatedById: req.user!.id } });
  if (r.count === 0) throw conflict('Vị trí vừa được người khác cập nhật. Vui lòng tải lại trang.');
  await recordStatusChange(req, { projectId: p.projectId, entityType: 'position', entityId: p.id, field: 'qualityStatus', from: p.qualityStatus, to, note, isCorrection }, tx);
}

/** Đổi trạng thái ký biên bản của vị trí + lịch sử (không ghi nếu không đổi). */
async function setSign(req: Request, tx: Tx, positionId: string, to: PositionSignStatus, note: string) {
  const p = await tx.productPosition.findUniqueOrThrow({ where: { id: positionId } });
  if (p.signStatus === to) return;
  await tx.productPosition.update({ where: { id: p.id }, data: { signStatus: to, updatedById: req.user!.id } });
  await recordStatusChange(req, { projectId: p.projectId, entityType: 'position', entityId: p.id, field: 'signStatus', from: p.signStatus, to, note }, tx);
}

// ═════════════════════ Checklist mẫu ═════════════════════

const templateItemSchema = z.object({
  name: z.string().trim().min(1, 'Nhập tên tiêu chí'),
  resultType: z.nativeEnum(ChecklistResultType).default('PASS_FAIL'),
  unit: optionalString,
  requiredValue: z.number().nullable().optional(),
  toleranceMinus: z.number().nullable().optional(),
  tolerancePlus: z.number().nullable().optional(),
  valueNote: optionalString,
  sourceVersionId: z.string().uuid('Chọn hồ sơ nguồn').nullable().optional(),
  sourceClause: optionalString,
  photoRequired: z.boolean().default(false),
  mustPass: z.boolean().default(true),
});
const templateSchema = z.object({
  workItemId: z.string().uuid('Chọn hạng mục'),
  stage: z.nativeEnum(InstallationStage),
  name: z.string().trim().min(1, 'Nhập tên checklist'),
  note: optionalString,
  items: z.array(templateItemSchema).min(1, 'Checklist phải có ít nhất một tiêu chí'),
});

/** Kiểm tra toàn bộ tiêu chí: nguồn bắt buộc và phải là hồ sơ Đã ký duyệt đúng loại. */
async function validateTemplate(req: Request, data: z.infer<typeof templateSchema>) {
  const projectId = req.ctx!.project.id;
  const wi = await prisma.category.findUnique({ where: { id: data.workItemId } });
  if (!wi || wi.type !== 'WORK_ITEM') throw badRequest('Hạng mục không hợp lệ');
  const missing: MissingCondition[] = data.items.flatMap((it, i) => validateTemplateItem(it, i));
  for (const [i, it] of data.items.entries()) {
    if (!it.sourceVersionId) continue;
    try {
      await assertReferenceableVersion(projectId, it.sourceVersionId, CRITERIA_SOURCE_TYPES);
    } catch (e) {
      const ms = (e as { missing?: MissingCondition[] }).missing ?? [];
      missing.push(...ms.map((x) => ({ ...x, code: `${x.code}:${i}`, message: `Tiêu chí ${i + 1} "${it.name}": ${x.message}` })));
    }
  }
  if (missing.length) throw blocked('Checklist chưa hợp lệ', missing);
}

const templateInclude = {
  workItem: { select: { id: true, code: true, name: true } },
  items: { orderBy: { sortOrder: 'asc' } },
  _count: { select: { inspections: true } },
} satisfies Prisma.ChecklistTemplateInclude;

/** Kèm thông tin hồ sơ nguồn của từng tiêu chí (để hiển thị và cảnh báo nguồn hết hiệu lực). */
async function withSources<T extends { items: { sourceVersionId: string }[] }>(templates: T[]) {
  const ids = [...new Set(templates.flatMap((t) => t.items.map((i) => i.sourceVersionId)))];
  const versions = await prisma.documentVersion.findMany({ where: { id: { in: ids } }, include: { document: { select: { id: true, code: true, name: true } } } });
  const map = new Map(versions.map((v) => [v.id, { id: v.id, revision: v.revision, status: v.status, document: v.document }]));
  return templates.map((t) => ({ ...t, items: t.items.map((i) => ({ ...i, source: map.get(i.sourceVersionId) ?? null })) }));
}

installationsRouter.get('/checklist-templates', async (req, res) => {
  const where: Prisma.ChecklistTemplateWhereInput = {
    projectId: req.ctx!.project.id,
    ...(q(req, 'stage') ? { stage: q(req, 'stage') as InstallationStage } : {}),
    ...(q(req, 'workItemId') ? { workItemId: q(req, 'workItemId') } : {}),
    ...(q(req, 'all') === 'true' ? {} : { active: true }),
  };
  const items = await prisma.checklistTemplate.findMany({ where, include: templateInclude, orderBy: [{ workItem: { sortOrder: 'asc' } }, { stage: 'asc' }, { version: 'desc' }] });
  res.json({ items: await withSources(items) });
});

/** Tạo checklist: phiên bản mới của cặp hạng mục × công đoạn; phiên bản cũ ngừng dùng (phiếu cũ vẫn giữ). */
async function createTemplateVersion(req: Request, tx: Tx, data: z.infer<typeof templateSchema>, previousId?: string) {
  const projectId = req.ctx!.project.id;
  const max = await tx.checklistTemplate.aggregate({ where: { projectId, workItemId: data.workItemId, stage: data.stage }, _max: { version: true } });
  await tx.checklistTemplate.updateMany({ where: { projectId, workItemId: data.workItemId, stage: data.stage, active: true }, data: { active: false } });
  const t = await tx.checklistTemplate.create({
    data: {
      projectId,
      workItemId: data.workItemId,
      stage: data.stage,
      version: (max._max.version ?? 0) + 1,
      name: data.name,
      note: data.note,
      createdById: req.user!.id,
      updatedById: req.user!.id,
      items: {
        create: data.items.map((it, i) => ({
          sortOrder: i + 1,
          name: it.name,
          resultType: it.resultType,
          unit: it.unit,
          requiredValue: it.requiredValue ?? null,
          toleranceMinus: it.toleranceMinus ?? null,
          tolerancePlus: it.tolerancePlus ?? null,
          valueNote: it.valueNote,
          sourceVersionId: it.sourceVersionId!,
          sourceClause: it.sourceClause!,
          photoRequired: it.photoRequired,
          mustPass: it.mustPass,
        })),
      },
    },
    include: { items: true },
  });
  // Ghim revision nguồn của từng tiêu chí (hồ sơ sẽ hiện "đang được tham chiếu")
  await tx.documentReference.createMany({
    data: t.items.map((it) => ({ projectId, entityType: 'checklist_item', entityId: it.id, entityLabel: `Checklist ${t.name} v${t.version}: ${it.name}`, documentVersionId: it.sourceVersionId, isOpen: true, createdById: req.user!.id })),
  });
  await logActivity(req, { action: 'CREATE', entityType: 'checklist_template', entityId: t.id, summary: `${previousId ? 'Tạo phiên bản mới' : 'Tạo'} checklist "${t.name}" v${t.version} (${STAGE_LABEL[t.stage]})`, after: data }, tx);
  return t;
}

installationsRouter.post('/checklist-templates', requirePerm('CONFIG_CATALOG'), async (req, res) => {
  const data = templateSchema.parse(req.body);
  await validateTemplate(req, data);
  const t = await prisma.$transaction((tx) => createTemplateVersion(req, tx, data));
  res.status(201).json(t);
});

/** Sửa checklist: nếu chưa phiếu nào dùng → sửa tại chỗ; đã dùng → tạo phiên bản mới (phiếu cũ không đổi). */
installationsRouter.put('/checklist-templates/:id', requirePerm('CONFIG_CATALOG'), async (req, res) => {
  const before = await prisma.checklistTemplate.findFirst({ where: { id: param(req, 'id'), projectId: req.ctx!.project.id }, include: { items: true, _count: { select: { inspections: true } } } });
  if (!before) throw notFound();
  const data = templateSchema.parse({ ...req.body, workItemId: before.workItemId, stage: before.stage });
  await validateTemplate(req, data);
  const t = await prisma.$transaction(async (tx) => {
    if (before._count.inspections > 0) return { ...(await createTemplateVersion(req, tx, data, before.id)), newVersion: true };
    await tx.documentReference.deleteMany({ where: { entityType: 'checklist_item', entityId: { in: before.items.map((i) => i.id) } } });
    await tx.checklistTemplate.delete({ where: { id: before.id } });
    const created = await tx.checklistTemplate.create({
      data: {
        id: before.id,
        projectId: before.projectId,
        workItemId: before.workItemId,
        stage: before.stage,
        version: before.version,
        name: data.name,
        note: data.note,
        active: true,
        createdById: before.createdById,
        updatedById: req.user!.id,
        items: { create: data.items.map((it, i) => ({ ...it, sortOrder: i + 1, sourceVersionId: it.sourceVersionId!, sourceClause: it.sourceClause!, requiredValue: it.requiredValue ?? null, toleranceMinus: it.toleranceMinus ?? null, tolerancePlus: it.tolerancePlus ?? null })) },
      },
      include: { items: true },
    });
    await tx.documentReference.createMany({
      data: created.items.map((it) => ({ projectId: created.projectId, entityType: 'checklist_item', entityId: it.id, entityLabel: `Checklist ${created.name} v${created.version}: ${it.name}`, documentVersionId: it.sourceVersionId, isOpen: true, createdById: req.user!.id })),
    });
    await logActivity(req, { action: 'UPDATE', entityType: 'checklist_template', entityId: created.id, summary: `Sửa checklist "${created.name}" v${created.version} (chưa dùng)`, before, after: data }, tx);
    return { ...created, newVersion: false };
  });
  res.json(t);
});

installationsRouter.post('/checklist-templates/:id/deactivate', requirePerm('CONFIG_CATALOG'), async (req, res) => {
  const t = await prisma.checklistTemplate.findFirst({ where: { id: param(req, 'id'), projectId: req.ctx!.project.id } });
  if (!t) throw notFound();
  await prisma.$transaction(async (tx) => {
    await tx.checklistTemplate.update({ where: { id: t.id }, data: { active: false, updatedById: req.user!.id } });
    await logActivity(req, { action: 'UPDATE', entityType: 'checklist_template', entityId: t.id, summary: `Ngừng dùng checklist "${t.name}" v${t.version}` }, tx);
  });
  res.json({ ok: true });
});

// ═════════════════════ Phiếu nghiệm thu lắp đặt ═════════════════════

const listInclude = {
  workItem: { select: { id: true, code: true, name: true } },
  team: { select: { id: true, name: true } },
  inspector: { select: { id: true, fullName: true } },
  template: { select: { id: true, name: true, version: true } },
  rounds: {
    select: { id: true, positionId: true, roundNo: true, kind: true, result: true, position: { select: { id: true, code: true, qualityStatus: true, block: { select: { code: true } }, floor: { select: { code: true } } } } },
    orderBy: [{ positionId: 'asc' }, { roundNo: 'asc' }],
  },
} satisfies Prisma.InstallationInspectionInclude;

/** Điều kiện lọc danh sách phiếu lắp đặt — dùng chung cho danh sách và xuất Excel. */
export function installationWhere(req: Request): Prisma.InstallationInspectionWhereInput {
  const search = q(req, 'search');
  const from = q(req, 'from');
  const to = q(req, 'to');
  return {
    projectId: req.ctx!.project.id,
    ...(q(req, 'includeVoided') === 'true' ? {} : { voidedAt: null }),
    ...(q(req, 'stage') ? { stage: q(req, 'stage') as InstallationStage } : {}),
    ...(q(req, 'workItemId') ? { workItemId: q(req, 'workItemId') } : {}),
    ...(q(req, 'signStatus') ? { signStatus: q(req, 'signStatus') as never } : {}),
    ...(q(req, 'teamId') ? { teamId: q(req, 'teamId') } : {}),
    ...(q(req, 'blockId') ? { rounds: { some: { position: { blockId: q(req, 'blockId') } } } } : {}),
    ...(q(req, 'positionId') ? { rounds: { some: { positionId: q(req, 'positionId') } } } : {}),
    ...(q(req, 'roundResult') ? { rounds: { some: { result: q(req, 'roundResult') as never } } } : {}),
    ...(from || to ? { inspectionDate: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(`${to}T23:59:59`) } : {}) } } : {}),
    ...(search
      ? { OR: [{ code: { contains: search, mode: 'insensitive' } }, { minutesNo: { contains: search, mode: 'insensitive' } }, { rounds: { some: { position: { code: { contains: search, mode: 'insensitive' } } } } }] }
      : {}),
  };
}

installationsRouter.get('/installation-inspections', async (req, res) => {
  const { skip, take, page, pageSize } = pagination(req);
  const where = installationWhere(req);
  const [items, total] = await Promise.all([
    prisma.installationInspection.findMany({ where, include: listInclude, orderBy: [{ inspectionDate: 'desc' }, { code: 'desc' }], skip, take }),
    prisma.installationInspection.count({ where }),
  ]);
  res.json({ items, total, page, pageSize });
});

/** Các vị trí đủ điều kiện cho một công đoạn — để chọn khi tạo phiếu. */
installationsRouter.get('/installation-eligible-positions', async (req, res) => {
  const stage = z.nativeEnum(InstallationStage).parse(q(req, 'stage'));
  const workItemId = q(req, 'workItemId');
  const positions = await prisma.productPosition.findMany({
    where: {
      projectId: req.ctx!.project.id,
      voidedAt: null,
      ...(workItemId ? { productType: { workItemId } } : {}),
      ...(q(req, 'blockId') ? { blockId: q(req, 'blockId') } : {}),
      ...(q(req, 'floorId') ? { floorId: q(req, 'floorId') } : {}),
      ...(q(req, 'areaId') ? { areaId: q(req, 'areaId') } : {}),
    },
    include: { block: { select: { code: true } }, floor: { select: { code: true, sortOrder: true } }, area: { select: { code: true, sortOrder: true } }, productType: { select: { code: true } } },
    orderBy: [{ block: { sortOrder: 'asc' } }, { floor: { sortOrder: 'asc' } }, { area: { sortOrder: 'asc' } }, { code: 'asc' }],
    take: 1000,
  });
  const open = await openRoundsByPosition(positions.map((p) => p.id), stage);
  res.json({
    items: positions.map((p) => ({ ...p, reason: eligibilityForStage(stage, p) ?? (open.has(p.id) ? `${p.code}: đang có phiếu ${open.get(p.id)} chưa kết thúc ở công đoạn này` : null) })),
  });
});

/** Vị trí đang có lần kiểm tra chưa kết thúc (Đang kiểm tra / Không đạt chưa kiểm tra lại) ở cùng công đoạn. */
async function openRoundsByPosition(positionIds: string[], stage: InstallationStage) {
  const rounds = await prisma.inspectionRound.findMany({
    where: { positionId: { in: positionIds }, inspection: { stage, voidedAt: null } },
    include: { inspection: { select: { code: true } } },
    orderBy: { roundNo: 'desc' },
  });
  const latest = new Map<string, (typeof rounds)[number]>();
  for (const r of rounds) {
    const k = `${r.inspectionId}:${r.positionId}`;
    if (!latest.has(k)) latest.set(k, r);
  }
  const open = new Map<string, string>();
  for (const r of latest.values()) if (r.result !== 'PASS') open.set(r.positionId, r.inspection.code);
  return open;
}

const createSchema = z.object({
  stage: z.nativeEnum(InstallationStage),
  workItemId: z.string().uuid('Chọn hạng mục'),
  positionIds: z.array(z.string().uuid()).min(1, 'Chọn ít nhất một vị trí'),
  drawingVersionId: optionalString,
  methodVersionId: optionalString,
  workTypeId: optionalString,
  teamId: optionalString,
  constructionDate: optionalDate,
  inspectionDate: optionalDate,
  minutesNo: optionalString,
  note: optionalString,
});

installationsRouter.post('/installation-inspections', requirePerm('INSPECTION_CREATE'), async (req, res) => {
  const data = createSchema.parse(req.body);
  const projectId = req.ctx!.project.id;
  const missing: MissingCondition[] = [];

  // 1) Checklist mẫu đang dùng của cặp hạng mục × công đoạn
  const template = await prisma.checklistTemplate.findFirst({ where: { projectId, workItemId: data.workItemId, stage: data.stage, active: true }, include: { items: { orderBy: { sortOrder: 'asc' } } } });
  if (!template && STAGES_REQUIRING_TEMPLATE.includes(data.stage)) {
    missing.push({ code: 'noTemplate', message: `Chưa có checklist mẫu cho hạng mục này ở công đoạn "${STAGE_LABEL[data.stage]}" — Trưởng bộ phận hồ sơ cấu hình tại Danh mục → Checklist mẫu`, link: '/categories?tab=checklists' });
  }
  // 2) Bản vẽ / biện pháp: chỉ revision Đã ký duyệt đúng loại
  let drawingInfo: Awaited<ReturnType<typeof assertReferenceableVersion>> | null = null;
  let methodInfo: Awaited<ReturnType<typeof assertReferenceableVersion>> | null = null;
  if (data.drawingVersionId) drawingInfo = await assertReferenceableVersion(projectId, data.drawingVersionId, DRAWING_TYPES);
  else if (STAGES_REQUIRING_DRAWING.includes(data.stage)) missing.push({ code: 'noDrawing', message: 'Chọn bản vẽ thi công đã ký duyệt' });
  if (data.methodVersionId) methodInfo = await assertReferenceableVersion(projectId, data.methodVersionId, METHOD_TYPES);
  // 3) Vị trí: thuộc dự án, đúng hạng mục, đủ điều kiện công đoạn, không trùng phiếu đang mở
  const positions = await prisma.productPosition.findMany({ where: { id: { in: data.positionIds }, projectId, voidedAt: null }, include: { productType: true } });
  if (positions.length !== new Set(data.positionIds).size) missing.push({ code: 'positions', message: 'Có vị trí không thuộc dự án hoặc đã huỷ' });
  for (const p of positions) {
    if (p.productType.workItemId !== data.workItemId) missing.push({ code: `workItem:${p.code}`, message: `${p.code}: không thuộc hạng mục của phiếu`, link: positionLink(p.id) });
    const reason = eligibilityForStage(data.stage, p);
    if (reason) missing.push({ code: `eligible:${p.code}`, message: reason, link: positionLink(p.id) });
  }
  const open = await openRoundsByPosition(data.positionIds, data.stage);
  for (const p of positions) if (open.has(p.id)) missing.push({ code: `open:${p.code}`, message: `${p.code}: đang có phiếu ${open.get(p.id)} chưa kết thúc ở công đoạn này`, link: positionLink(p.id) });
  if (missing.length) throw blocked('Chưa đủ điều kiện tạo phiếu', missing);

  const userId = req.user!.id;
  let created;
  for (let attempt = 0; attempt < 3; attempt++) {
    const n = (await prisma.installationInspection.count({ where: { projectId } })) + 1;
    const code = `LD-${String(n).padStart(4, '0')}`;
    try {
      created = await prisma.$transaction(async (tx) => {
        const insp = await tx.installationInspection.create({
          data: {
            projectId,
            code,
            minutesNo: data.minutesNo ?? `BB-LD-${String(n).padStart(4, '0')}`,
            stage: data.stage,
            workItemId: data.workItemId,
            workTypeId: data.workTypeId,
            templateId: template?.id,
            teamId: data.teamId,
            inspectorId: userId,
            constructionDate: data.constructionDate,
            inspectionDate: data.inspectionDate ?? new Date(),
            drawingVersionId: data.drawingVersionId,
            methodVersionId: data.methodVersionId,
            note: data.note,
            createdById: userId,
            updatedById: userId,
          },
        });
        // Lần kiểm tra 1 cho từng vị trí, kèm các tiêu chí của checklist (chưa có kết quả)
        for (const p of positions) {
          await tx.inspectionRound.create({
            data: {
              projectId,
              inspectionId: insp.id,
              positionId: p.id,
              roundNo: 1,
              kind: data.stage === 'SUPERVISOR' ? 'SUPERVISOR' : 'CHECK',
              inspectorId: userId,
              createdById: userId,
              items: data.stage === 'SUPERVISOR' ? undefined : { create: (template?.items ?? []).map((ti) => ({ templateItemId: ti.id })) },
            },
          });
        }
        const refs = [drawingInfo, methodInfo].filter(Boolean) as NonNullable<typeof drawingInfo>[];
        if (refs.length) {
          await tx.documentReference.createMany({
            data: refs.map((r) => ({ projectId, entityType: ENTITY, entityId: insp.id, entityLabel: `Phiếu nghiệm thu lắp đặt ${code}`, documentVersionId: r.documentVersionId, isOpen: true, createdById: userId })),
          });
        }
        await recordStatusChange(req, { projectId, entityType: ENTITY, entityId: insp.id, field: 'created', from: null, to: data.stage, note: `${STAGE_LABEL[data.stage]} — ${positions.length} vị trí` }, tx);
        await logActivity(req, { action: 'CREATE', entityType: ENTITY, entityId: insp.id, summary: `Tạo phiếu ${code} (${STAGE_LABEL[data.stage]}, ${positions.length} vị trí)`, after: data }, tx);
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

async function loadInspection(req: Request, id: string) {
  const insp = await prisma.installationInspection.findFirst({ where: { id, projectId: req.ctx!.project.id } });
  if (!insp) throw notFound('Không tìm thấy phiếu nghiệm thu lắp đặt');
  return insp;
}
const assertActive = (insp: { voidedAt: Date | null }) => {
  if (insp.voidedAt) throw conflict('Phiếu đã bị huỷ');
};

/** Hiệu lực của bản vẽ tham chiếu: còn Đã ký duyệt không (null nếu phiếu không có bản vẽ). */
async function drawingState(versionId: string | null) {
  if (!versionId) return { valid: null as boolean | null, link: undefined as string | undefined };
  const v = await prisma.documentVersion.findUnique({ where: { id: versionId } });
  return { valid: v?.status === 'APPROVED', link: v ? `/documents/${v.documentId}` : undefined };
}

installationsRouter.get('/installation-inspections/:id', async (req, res) => {
  const project = req.ctx!.project;
  const insp = await prisma.installationInspection.findFirst({
    where: { id: param(req, 'id'), projectId: project.id },
    include: {
      workItem: { select: { id: true, code: true, name: true } },
      workType: { select: { id: true, name: true } },
      team: { select: { id: true, name: true } },
      inspector: { select: { id: true, fullName: true } },
      template: { include: { items: { orderBy: { sortOrder: 'asc' } } } },
      rounds: {
        include: {
          items: true,
          position: {
            include: { block: { select: { code: true } }, floor: { select: { code: true, name: true } }, area: { select: { code: true } }, productType: { select: { code: true, workItem: { select: { code: true, name: true } } } } },
          },
        },
        orderBy: [{ positionId: 'asc' }, { roundNo: 'asc' }],
      },
    },
  });
  if (!insp) throw notFound('Không tìm thấy phiếu nghiệm thu lắp đặt');
  const roundIds = insp.rounds.map((r) => r.id);
  const itemIds = insp.rounds.flatMap((r) => r.items.map((i) => i.id));
  const versionIds = [insp.drawingVersionId, insp.methodVersionId, ...(insp.template?.items.map((i) => i.sourceVersionId) ?? [])].filter(Boolean) as string[];
  const defects = await prisma.defect.findMany({
    where: { roundId: { in: roundIds }, voidedAt: null },
    select: { id: true, code: true, status: true, source: true, description: true, roundId: true, blocksSubmission: true, dueDate: true, severity: { select: { code: true, name: true } } },
    orderBy: { code: 'asc' },
  });
  const [photos, signatures, versions, history, fieldTests] = await Promise.all([
    prisma.attachment.groupBy({ by: ['entityType', 'entityId', 'kind'], where: { projectId: project.id, voidedAt: null, OR: [{ entityType: 'inspection_item', entityId: { in: itemIds } }, { entityType: 'inspection_round', entityId: { in: roundIds } }] }, _count: true }),
    prisma.signature.findMany({ where: { entityType: ENTITY, entityId: insp.id }, orderBy: { signedAt: 'asc' } }),
    prisma.documentVersion.findMany({ where: { id: { in: versionIds } }, include: { document: { select: { id: true, code: true, name: true } }, approvalCode: { select: { code: true } } } }),
    prisma.approvalHistory.findMany({ where: { projectId: project.id, OR: [{ entityType: ENTITY, entityId: insp.id }, { entityType: 'position', entityId: { in: insp.rounds.map((r) => r.positionId) } }] }, orderBy: { createdAt: 'desc' }, take: 300 }),
    prisma.attachment.groupBy({ by: ['entityId'], where: { projectId: project.id, entityType: 'position', kind: 'FIELD_TEST', voidedAt: null, entityId: { in: insp.rounds.map((r) => r.positionId) } }, _count: true }),
  ]);
  const photoCount = (entityType: string, id: string, kind?: string) => photos.filter((p) => p.entityType === entityType && p.entityId === id && (!kind || p.kind === kind)).reduce((s, p) => s + p._count, 0);
  const vmap = new Map(versions.map((v) => [v.id, { id: v.id, revision: v.revision, status: v.status, approvalGroup: v.approvalGroup, approvalCode: v.approvalCode?.code, approvalComments: v.approvalComments, document: v.document }]));
  const tItems = new Map((insp.template?.items ?? []).map((t) => [t.id, t]));
  const requiredRoles = signRolesFor(project, insp.stage);
  const signed = [...new Set(signatures.filter((s) => !s.voidedAt).map((s) => s.signRole))];
  res.json({
    inspection: {
      ...insp,
      template: insp.template ? { ...insp.template, items: insp.template.items.map((t) => ({ ...t, source: vmap.get(t.sourceVersionId) ?? null })) } : null,
      rounds: insp.rounds.map((r) => ({
        ...r,
        defects: defects.filter((x) => x.roundId === r.id),
        afterFixPhotos: photoCount('inspection_round', r.id, 'AFTER_FIX'),
        photos: photoCount('inspection_round', r.id),
        items: r.items.map((i) => {
          const t = tItems.get(i.templateItemId);
          return { ...i, photoCount: photoCount('inspection_item', i.id), suggestion: t ? suggestFromMeasurement(t, i.measuredValue) : null };
        }),
      })),
    },
    drawing: insp.drawingVersionId ? vmap.get(insp.drawingVersionId) ?? null : null,
    method: insp.methodVersionId ? vmap.get(insp.methodVersionId) ?? null : null,
    signatures,
    requiredRoles,
    missingRoles: requiredRoles.filter((r) => !signed.includes(r)),
    signRoles: SIGN_ROLES,
    fieldTestWorkItems: project.fieldTestWorkItems,
    fieldTests: Object.fromEntries(fieldTests.map((f) => [f.entityId, f._count])),
    history,
  });
});

const headerSchema = z.object({ minutesNo: optionalString, constructionDate: optionalDate, inspectionDate: optionalDate, teamId: optionalString, workTypeId: optionalString, note: optionalString });

installationsRouter.put('/installation-inspections/:id', requirePerm('INSPECTION_CREATE'), async (req, res) => {
  const insp = await loadInspection(req, param(req, 'id'));
  assertActive(insp);
  if (insp.signStatus !== 'NOT_CREATED') throw conflict('Biên bản đã lập — thông tin phiếu đã khoá');
  const data = headerSchema.parse(req.body);
  const u = await prisma.$transaction(async (tx) => {
    const r = await tx.installationInspection.update({ where: { id: insp.id }, data: { ...data, inspectionDate: data.inspectionDate ?? undefined, updatedById: req.user!.id } });
    await logActivity(req, { action: 'UPDATE', entityType: ENTITY, entityId: insp.id, summary: `Sửa thông tin phiếu ${insp.code}`, before: insp, after: data }, tx);
    return r;
  });
  res.json(u);
});

installationsRouter.post('/installation-inspections/:id/void', requirePerm('VOID_SIGNED'), async (req, res) => {
  const { reason } = z.object({ reason: z.string().trim().min(3, 'Nhập lý do huỷ') }).parse(req.body);
  const insp = await loadInspection(req, param(req, 'id'));
  assertActive(insp);
  await prisma.$transaction(async (tx) => {
    const g = await tx.installationInspection.updateMany({ where: { id: insp.id, voidedAt: null }, data: { voidedAt: new Date(), voidReason: reason, updatedById: req.user!.id } });
    if (g.count === 0) throw conflict('Phiếu vừa được người khác cập nhật');
    await tx.documentReference.updateMany({ where: { entityType: ENTITY, entityId: insp.id }, data: { isOpen: false } });
    await recordStatusChange(req, { projectId: insp.projectId, entityType: ENTITY, entityId: insp.id, field: 'voided', from: null, to: 'VOIDED', note: reason }, tx);
    await logActivity(req, { action: 'VOID', entityType: ENTITY, entityId: insp.id, summary: `Huỷ phiếu ${insp.code}: ${reason}. Trạng thái vị trí không tự lùi — dùng sửa nhầm nếu cần.` }, tx);
  });
  res.json({ ok: true });
});

/** Xoá phiếu: chỉ khi chưa có lần kiểm tra nào được kết luận và chưa có chữ ký. */
installationsRouter.delete('/installation-inspections/:id', async (req, res) => {
  const insp = await loadInspection(req, param(req, 'id'));
  if (!req.ctx!.can('DELETE_UNSIGNED', insp.createdById)) throw forbidden('Chỉ Admin hoặc người tạo được xoá phiếu chưa ký');
  const [concluded, sigs] = await Promise.all([
    prisma.inspectionRound.count({ where: { inspectionId: insp.id, result: { not: 'PENDING' } } }),
    prisma.signature.count({ where: { entityType: ENTITY, entityId: insp.id } }),
  ]);
  if (concluded > 0 || sigs > 0 || insp.submittedAt) throw conflict('Phiếu đã có kết luận / chữ ký / đã trình — chỉ được huỷ (có lý do)');
  await prisma.$transaction(async (tx) => {
    await tx.documentReference.deleteMany({ where: { entityType: ENTITY, entityId: insp.id } });
    await tx.installationInspection.delete({ where: { id: insp.id } });
    await logActivity(req, { action: 'DELETE', entityType: ENTITY, entityId: insp.id, summary: `Xoá phiếu chưa kết luận ${insp.code}`, before: insp }, tx);
  });
  res.json({ ok: true });
});

// ═════════════════════ Lần kiểm tra: checklist, kết luận, khắc phục, kiểm tra lại ═════════════════════

async function loadRound(req: Request, rid: string) {
  const r = await prisma.inspectionRound.findFirst({
    where: { id: rid, projectId: req.ctx!.project.id },
    include: { inspection: true, position: { include: { productType: { include: { workItem: true } } } }, items: { include: { templateItem: true } } },
  });
  if (!r) throw notFound('Không tìm thấy lần kiểm tra');
  assertActive(r.inspection);
  return r;
}

/** Lần kiểm tra mới nhất của vị trí trong phiếu. */
async function latestRoundOf(inspectionId: string, positionId: string, tx: Tx | typeof prisma = prisma) {
  return tx.inspectionRound.findFirstOrThrow({ where: { inspectionId, positionId }, orderBy: { roundNo: 'desc' } });
}

const itemsSchema = z.object({
  items: z.array(
    z.object({
      templateItemId: z.string().uuid(),
      measuredValue: z.number().nullable().optional(),
      passed: z.boolean().nullable().optional(),
      note: optionalString,
    }),
  ),
});

/** Điền checklist, giá trị đo (QA/QC, Giám sát hiện trường). Chỉ khi lần kiểm tra đang mở. */
installationsRouter.put('/inspection-rounds/:rid/items', requirePerm('CHECKLIST_FILL'), async (req, res) => {
  const r = await loadRound(req, param(req, 'rid'));
  if (r.result !== 'PENDING') throw conflict('Lần kiểm tra đã kết luận — tạo lần kiểm tra lại để ghi kết quả mới');
  const { items } = itemsSchema.parse(req.body);
  const byTemplate = new Map(r.items.map((i) => [i.templateItemId, i]));
  await prisma.$transaction(async (tx) => {
    for (const it of items) {
      const row = byTemplate.get(it.templateItemId);
      if (!row) throw badRequest('Tiêu chí không thuộc checklist của phiếu');
      await tx.inspectionItem.update({
        where: { id: row.id },
        data: {
          ...(it.measuredValue !== undefined ? { measuredValue: it.measuredValue } : {}),
          ...(it.passed !== undefined ? { passed: it.passed } : {}),
          ...(it.note !== undefined ? { note: it.note } : {}),
          updatedById: req.user!.id,
        },
      });
    }
    await logActivity(req, { action: 'UPDATE', entityType: 'inspection_round', entityId: r.id, summary: `Ghi checklist ${r.position.code} lần ${r.roundNo} (phiếu ${r.inspection.code})`, after: items }, tx);
  });
  const fresh = await prisma.inspectionItem.findMany({ where: { roundId: r.id }, include: { templateItem: true } });
  res.json({ items: fresh.map((i) => ({ ...i, suggestion: suggestFromMeasurement(i.templateItem, i.measuredValue) })) });
});

const concludeSchema = z.object({ result: z.enum(['PASS', 'FAIL']), note: optionalString, confirm: z.boolean().default(false) });

/**
 * Kết luận lần kiểm tra (QA/QC). Với công đoạn Nghiệm thu nội bộ, kết luận kéo theo trạng thái chất lượng (mục 6.8):
 *   Chờ NT nội bộ / Đã khắc phục – chờ kiểm tra lại → Đạt nghiệm thu nội bộ (PASS) hoặc Không đạt – cần khắc phục (FAIL).
 */
installationsRouter.post('/inspection-rounds/:rid/conclude', requirePerm('INSPECTION_CONCLUDE'), async (req, res) => {
  const r = await loadRound(req, param(req, 'rid'));
  if (r.kind !== 'CHECK') throw badRequest('Kết quả của tư vấn ghi nhận bằng thao tác "Ghi nhận kết quả tư vấn"');
  if (r.result !== 'PENDING') throw conflict('Lần kiểm tra đã được kết luận');
  const body = concludeSchema.parse(req.body);
  const photoCounts = await prisma.attachment.groupBy({ by: ['entityId'], where: { entityType: 'inspection_item', entityId: { in: r.items.map((i) => i.id) }, voidedAt: null }, _count: true });
  const pc = new Map(photoCounts.map((p) => [p.entityId, p._count]));
  const drawing = await drawingState(r.inspection.drawingVersionId);
  const missing = missingForRoundConclusion(
    body.result,
    r.items.map((i) => ({ id: i.id, name: i.templateItem.name, resultType: i.templateItem.resultType, mustPass: i.templateItem.mustPass, photoRequired: i.templateItem.photoRequired, measuredValue: i.measuredValue, passed: i.passed, note: i.note, photoCount: pc.get(i.id) ?? 0 })),
    { confirmed: body.confirm, drawingValid: drawing.valid, note: body.note, link: link(r.inspectionId), drawingLink: drawing.link },
  );
  // Trạng thái chất lượng hiện tại phải khớp đúng bước (nội bộ)
  const internal = r.inspection.stage === 'INTERNAL';
  const expected: QualityStatus[] = r.roundNo === 1 ? ['AWAITING_INTERNAL'] : ['FIXED_AWAITING_RECHECK'];
  if (internal && !expected.includes(r.position.qualityStatus)) {
    missing.push({ code: 'qualityState', message: `${r.position.code}: trạng thái chất lượng hiện là "${QUALITY_LABEL[r.position.qualityStatus]}", không khớp bước kiểm tra này`, link: positionLink(r.positionId) });
  }
  // Mục 6.8: "Không đạt" cần ít nhất một lỗi được ghi nhận cho lần kiểm tra này
  if (body.result === 'FAIL' && (await roundDefects(r.id)).length === 0) {
    missing.push({ code: 'noDefect', message: 'Ghi nhận ít nhất một lỗi cho lần kiểm tra này (nút "Ghi lỗi" ở tiêu chí không đạt)', link: link(r.inspectionId) });
  }
  // Mục 6.4: lần kiểm tra lại liên kết với lỗi của lần trước — chỉ Đạt khi mọi lỗi đó đã được QA/QC kiểm tra lại đạt
  if (body.result === 'PASS' && r.prevRoundId) {
    const prevOpen = (await roundDefects(r.prevRoundId)).filter((d) => !RESOLVED_STATUSES.includes(d.status));
    if (prevOpen.length) {
      missing.push({ code: 'prevDefectsOpen', message: `Lỗi của lần trước chưa được kiểm tra lại đạt: ${prevOpen.map((d) => d.code).join(', ')}`, link: `/defects?roundId=${r.prevRoundId}` });
    }
  }
  if (missing.length) throw blocked('Chưa đủ điều kiện kết luận', missing);

  await prisma.$transaction(async (tx) => {
    const g = await tx.inspectionRound.updateMany({
      where: { id: r.id, result: 'PENDING' },
      data: { result: body.result, note: body.note ?? null, concludedById: req.user!.id, concludedByName: req.user!.fullName, concludedAt: new Date() },
    });
    if (g.count === 0) throw conflict('Lần kiểm tra vừa được người khác kết luận');
    await recordStatusChange(req, { projectId: r.projectId, entityType: ENTITY, entityId: r.inspectionId, field: `round:${r.position.code}`, from: 'PENDING', to: body.result, note: `${r.position.code} lần ${r.roundNo}${body.note ? ` — ${body.note}` : ''}` }, tx);
    if (internal) {
      await setQuality(req, tx, r.position, body.result === 'PASS' ? 'INTERNAL_PASSED' : 'FAILED_NEEDS_FIX', `Phiếu ${r.inspection.code} lần ${r.roundNo}: ${body.result === 'PASS' ? 'Đạt' : 'Không đạt'}`);
    }
    await logActivity(req, { action: 'CONFIRM', entityType: 'inspection_round', entityId: r.id, summary: `Kết luận ${r.position.code} lần ${r.roundNo} (${STAGE_LABEL[r.inspection.stage]}): ${body.result === 'PASS' ? 'Đạt' : 'Không đạt'}`, after: body }, tx);
  });
  res.json(await prisma.inspectionRound.findUniqueOrThrow({ where: { id: r.id } }));
});

/**
 * Báo đã khắc phục (Không đạt – cần khắc phục → Đã khắc phục – chờ kiểm tra lại, mục 6.8):
 * mọi lỗi của lần kiểm tra đã ở "Chờ kiểm tra lại" (tức đã có biện pháp và ảnh sau khắc phục) hoặc đã khắc phục.
 */
installationsRouter.post('/inspection-rounds/:rid/report-fix', requirePerm('DEFECT_FIX_UPDATE'), async (req, res) => {
  const r = await loadRound(req, param(req, 'rid'));
  const { fixNote } = z.object({ fixNote: z.string().trim().min(3, 'Nhập biện pháp khắc phục') }).parse(req.body);
  if (r.result !== 'FAIL') throw conflict('Chỉ báo khắc phục cho lần kiểm tra Không đạt');
  const latest = await latestRoundOf(r.inspectionId, r.positionId);
  if (latest.id !== r.id) throw conflict('Đã có lần kiểm tra mới hơn');
  const defects = await roundDefects(r.id);
  const notFixed = defects.filter((d) => !['AWAITING_RECHECK', 'FIXED', 'CLOSED'].includes(d.status));
  if (defects.length === 0 || notFixed.length) {
    throw blocked('Lỗi chưa khắc phục xong', [
      defects.length === 0
        ? { code: 'noDefect', message: 'Lần kiểm tra chưa có lỗi được ghi nhận', link: link(r.inspectionId) }
        : { code: 'defectsNotFixed', message: `Mọi lỗi phải ở "Chờ kiểm tra lại" (đã có biện pháp và ảnh sau khắc phục): còn ${notFixed.map((d) => d.code).join(', ')}`, link: `/defects?roundId=${r.id}` },
    ]);
  }
  await prisma.$transaction(async (tx) => {
    const g = await tx.inspectionRound.updateMany({ where: { id: r.id, fixReportedAt: null }, data: { fixNote, fixReportedAt: new Date(), fixReportedById: req.user!.id } });
    if (g.count === 0) throw conflict('Đã báo khắc phục');
    if (r.inspection.stage === 'INTERNAL' && r.position.qualityStatus === 'FAILED_NEEDS_FIX') {
      await setQuality(req, tx, r.position, 'FIXED_AWAITING_RECHECK', `Báo khắc phục: ${fixNote}`);
    }
    await logActivity(req, { action: 'UPDATE', entityType: 'inspection_round', entityId: r.id, summary: `Báo đã khắc phục ${r.position.code} (phiếu ${r.inspection.code}): ${fixNote}` }, tx);
  });
  res.json({ ok: true });
});

/** Kiểm tra lại: tạo lần kiểm tra mới (lần n+1) — lần trước giữ nguyên kết quả, giá trị đo, ảnh. */
installationsRouter.post('/inspection-rounds/:rid/recheck', requirePerm('INSPECTION_CREATE'), async (req, res) => {
  const r = await loadRound(req, param(req, 'rid'));
  const latest = await latestRoundOf(r.inspectionId, r.positionId);
  if (latest.id !== r.id) throw conflict('Đã có lần kiểm tra mới hơn');
  if (r.result !== 'FAIL') throw conflict('Chỉ kiểm tra lại sau lần kiểm tra Không đạt');
  if (!r.fixReportedAt) throw blocked('Chưa báo khắc phục', [{ code: 'noFix', message: 'Ghi nhận biện pháp khắc phục trước khi kiểm tra lại', link: link(r.inspectionId) }]);
  const template = r.inspection.templateId ? await prisma.checklistTemplateItem.findMany({ where: { templateId: r.inspection.templateId }, orderBy: { sortOrder: 'asc' } }) : [];
  const created = await prisma.$transaction(async (tx) => {
    const n = await tx.inspectionRound.create({
      data: {
        projectId: r.projectId,
        inspectionId: r.inspectionId,
        positionId: r.positionId,
        roundNo: r.roundNo + 1,
        kind: 'CHECK',
        prevRoundId: r.id,
        inspectorId: req.user!.id,
        createdById: req.user!.id,
        items: { create: template.map((t) => ({ templateItemId: t.id })) },
      },
    });
    await logActivity(req, { action: 'CREATE', entityType: 'inspection_round', entityId: n.id, summary: `Kiểm tra lại ${r.position.code} — lần ${n.roundNo} (phiếu ${r.inspection.code})` }, tx);
    return n;
  });
  res.status(201).json(created);
});

// ═════════════════════ Nghiệm thu tư vấn ═════════════════════

/** Trình tư vấn: Đạt nghiệm thu nội bộ → Đã trình tư vấn giám sát (cho mọi vị trí trong phiếu). */
installationsRouter.post('/installation-inspections/:id/submit', requirePerm('INSPECTION_CREATE'), async (req, res) => {
  const insp = await loadInspection(req, param(req, 'id'));
  assertActive(insp);
  if (insp.stage !== 'SUPERVISOR') throw badRequest('Chỉ phiếu nghiệm thu tư vấn mới trình tư vấn');
  if (insp.submittedAt) throw conflict('Phiếu đã trình tư vấn');
  const { submittedAt } = z.object({ submittedAt: optionalDate }).parse(req.body);
  const rounds = await prisma.inspectionRound.findMany({ where: { inspectionId: insp.id }, include: { position: { include: { productType: { include: { workItem: true } } } } } });
  const missing: MissingCondition[] = [];
  const seen = new Set<string>();
  for (const r of rounds) {
    if (seen.has(r.positionId)) continue;
    seen.add(r.positionId);
    missing.push(
      ...missingForSubmit(
        { code: r.position.code, qualityStatus: r.position.qualityStatus, signStatus: r.position.signStatus, workItemCode: r.position.productType.workItem.code },
        { submittedAt: submittedAt ?? null, link: positionLink(r.positionId) },
      ).filter((m) => !(m.code === 'submittedAt' && missing.some((x) => x.code === 'submittedAt'))),
    );
  }
  for (const b of await openBlockingDefects([...seen])) {
    const code = rounds.find((r) => r.positionId === b.positionId)!.position.code;
    missing.push({ code: `blockingDefect:${b.code}`, message: `${code}: còn lỗi ${b.code} có cờ "Chặn trình tư vấn" chưa đóng`, link: `/defects/${b.id}` });
  }
  if (missing.length) throw blocked('Chưa đủ điều kiện trình tư vấn', missing);
  await prisma.$transaction(async (tx) => {
    const g = await tx.installationInspection.updateMany({ where: { id: insp.id, submittedAt: null }, data: { submittedAt, updatedById: req.user!.id } });
    if (g.count === 0) throw conflict('Phiếu vừa được trình');
    for (const pid of seen) {
      const p = await tx.productPosition.findUniqueOrThrow({ where: { id: pid } });
      await setQuality(req, tx, p, 'SUBMITTED_TO_SUPERVISOR', `Trình tư vấn — phiếu ${insp.code}, ngày ${submittedAt!.toISOString().slice(0, 10)}`);
    }
    await recordStatusChange(req, { projectId: insp.projectId, entityType: ENTITY, entityId: insp.id, field: 'submitted', from: null, to: 'SUBMITTED', note: `Trình tư vấn ${seen.size} vị trí` }, tx);
    await logActivity(req, { action: 'STATUS', entityType: ENTITY, entityId: insp.id, summary: `Trình tư vấn phiếu ${insp.code} (${seen.size} vị trí)` }, tx);
  });
  res.json(await prisma.installationInspection.findUniqueOrThrow({ where: { id: insp.id } }));
});

const supervisorSchema = z.object({ result: z.enum(['PASS', 'FAIL']), note: optionalString });

/**
 * Ghi nhận kết quả tư vấn cho một vị trí — theo biên bản/văn bản có chữ ký tư vấn (bắt buộc đính kèm, ít nhất một lần cho phiếu).
 *  Đạt → Đạt nghiệm thu TVGS; không đạt → Tư vấn yêu cầu khắc phục — yêu cầu của tư vấn phải được ghi thành lỗi (nguồn: tư vấn).
 */
installationsRouter.post('/inspection-rounds/:rid/supervisor-result', requirePerm('INSPECTION_CONCLUDE'), formOnly, async (req, res) => {
  const r = await loadRound(req, param(req, 'rid'));
  if (r.kind !== 'SUPERVISOR') throw badRequest('Đây không phải lần ghi nhận kết quả tư vấn');
  if (r.result !== 'PENDING') throw conflict('Đã ghi nhận kết quả tư vấn cho lần này');
  const body = supervisorSchema.parse(parsePayload(req));
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  const missing: MissingCondition[] = [];
  if (!r.inspection.submittedAt) missing.push({ code: 'notSubmitted', message: 'Phiếu chưa trình tư vấn', link: link(r.inspectionId) });
  if (r.position.qualityStatus !== 'SUBMITTED_TO_SUPERVISOR') missing.push({ code: 'qualityState', message: `${r.position.code}: chưa ở trạng thái Đã trình tư vấn giám sát`, link: positionLink(r.positionId) });
  if (body.result === 'FAIL' && !(await roundDefects(r.id)).some((d) => d.source === 'SUPERVISOR')) {
    missing.push({ code: 'noSupervisorDefect', message: 'Ghi yêu cầu của tư vấn thành lỗi (nguồn: Tư vấn giám sát) cho vị trí này trước', link: link(r.inspectionId) });
  }
  if (missing.length) throw blocked('Chưa đủ điều kiện ghi nhận kết quả tư vấn', missing);
  const staged = await stageFiles(files);
  await prisma
    .$transaction(async (tx) => {
      const ids = await staged.save(tx, r.projectId, ENTITY, r.inspectionId, 'APPROVED', req.user!.id);
      const g = await tx.inspectionRound.updateMany({
        where: { id: r.id, result: 'PENDING' },
        data: { result: body.result, note: body.note ?? null, concludedById: req.user!.id, concludedByName: req.user!.fullName, concludedAt: new Date() },
      });
      if (g.count === 0) throw conflict('Kết quả tư vấn vừa được ghi nhận');
      await setQuality(req, tx, r.position, body.result === 'PASS' ? 'SUPERVISOR_PASSED' : 'SUPERVISOR_REQUESTED_FIX', `Kết quả tư vấn (phiếu ${r.inspection.code})${body.note ? `: ${body.note}` : ''}`);
      await recordStatusChange(req, { projectId: r.projectId, entityType: ENTITY, entityId: r.inspectionId, field: `supervisor:${r.position.code}`, from: 'PENDING', to: body.result, note: body.note, attachmentId: ids[0] }, tx);
      await logActivity(req, { action: 'CONFIRM', entityType: 'inspection_round', entityId: r.id, summary: `Ghi nhận kết quả tư vấn ${r.position.code}: ${body.result === 'PASS' ? 'Đạt' : 'Yêu cầu khắc phục'}` }, tx);
    })
    .catch(async (e) => {
      await staged.cleanup();
      throw e;
    });
  res.json({ ok: true });
});

/** Trình lại tư vấn sau khi khắc phục yêu cầu của tư vấn và QA/QC kiểm tra lại đạt (mục 6.8). */
installationsRouter.post('/inspection-rounds/:rid/resubmit', requirePerm('INSPECTION_CREATE'), async (req, res) => {
  const r = await loadRound(req, param(req, 'rid'));
  const { submittedAt } = z.object({ submittedAt: optionalDate }).parse(req.body);
  const latest = await latestRoundOf(r.inspectionId, r.positionId);
  const missing: MissingCondition[] = [];
  if (r.position.qualityStatus !== 'SUPERVISOR_REQUESTED_FIX') missing.push({ code: 'qualityState', message: `${r.position.code}: không ở trạng thái Tư vấn yêu cầu khắc phục` });
  if (latest.id !== r.id || r.kind !== 'CHECK' || r.result !== 'PASS') {
    missing.push({ code: 'recheckPass', message: 'QA/QC phải kiểm tra lại đạt các yêu cầu của tư vấn (lần kiểm tra lại mới nhất Đạt) trước khi trình lại', link: link(r.inspectionId) });
  }
  if (!submittedAt) missing.push({ code: 'submittedAt', message: 'Nhập ngày trình lại' });
  for (const b of await openBlockingDefects([r.positionId])) missing.push({ code: `blockingDefect:${b.code}`, message: `Còn lỗi ${b.code} có cờ "Chặn trình tư vấn" chưa đóng`, link: `/defects/${b.id}` });
  if (missing.length) throw blocked('Chưa đủ điều kiện trình lại', missing);
  await prisma.$transaction(async (tx) => {
    await setQuality(req, tx, r.position, 'SUBMITTED_TO_SUPERVISOR', `Trình lại tư vấn ngày ${submittedAt!.toISOString().slice(0, 10)}`);
    await tx.inspectionRound.create({ data: { projectId: r.projectId, inspectionId: r.inspectionId, positionId: r.positionId, roundNo: r.roundNo + 1, kind: 'SUPERVISOR', prevRoundId: r.id, createdById: req.user!.id } });
    await logActivity(req, { action: 'STATUS', entityType: ENTITY, entityId: r.inspectionId, summary: `Trình lại tư vấn ${r.position.code} (phiếu ${r.inspection.code})` }, tx);
  });
  res.json({ ok: true });
});

// ═════════════════════ Biên bản, chữ ký ═════════════════════

/** Lập biên bản: mọi vị trí trong phiếu có lần kiểm tra mới nhất Đạt; bản vẽ tham chiếu còn hiệu lực. */
installationsRouter.post('/installation-inspections/:id/minutes', requirePerm('INSPECTION_CREATE'), async (req, res) => {
  const insp = await loadInspection(req, param(req, 'id'));
  assertActive(insp);
  if (insp.signStatus !== 'NOT_CREATED') throw conflict('Biên bản đã được lập');
  const rounds = await prisma.inspectionRound.findMany({ where: { inspectionId: insp.id }, include: { position: true }, orderBy: { roundNo: 'desc' } });
  const latest = new Map<string, (typeof rounds)[number]>();
  for (const r of rounds) if (!latest.has(r.positionId)) latest.set(r.positionId, r);
  const missing: MissingCondition[] = [];
  for (const r of latest.values()) {
    if (r.result !== 'PASS') missing.push({ code: `notPassed:${r.position.code}`, message: `${r.position.code}: lần kiểm tra mới nhất (lần ${r.roundNo}) chưa Đạt`, link: link(insp.id) });
  }
  const drawing = await drawingState(insp.drawingVersionId);
  if (drawing.valid === false) missing.push({ code: 'drawingOutdated', message: 'Bản vẽ tham chiếu không còn hiệu lực', link: drawing.link });
  if (missing.length) throw blocked('Chưa đủ điều kiện lập biên bản', missing);
  await prisma.$transaction(async (tx) => {
    const g = await tx.installationInspection.updateMany({ where: { id: insp.id, signStatus: 'NOT_CREATED' }, data: { signStatus: 'CREATED_UNSIGNED', minutesCreatedAt: new Date(), updatedById: req.user!.id } });
    if (g.count === 0) throw conflict('Biên bản vừa được lập');
    await recordStatusChange(req, { projectId: insp.projectId, entityType: ENTITY, entityId: insp.id, field: 'signStatus', from: 'NOT_CREATED', to: 'CREATED_UNSIGNED', note: 'Lập biên bản' }, tx);
    if (insp.stage === 'INTERNAL') {
      for (const pid of latest.keys()) {
        const p = await tx.productPosition.findUniqueOrThrow({ where: { id: pid } });
        if (SIGN_RANK[p.signStatus] < SIGN_RANK.CREATED_UNSIGNED) await setSign(req, tx, pid, 'CREATED_UNSIGNED', `Lập biên bản nội bộ ${insp.minutesNo}`);
      }
    }
    await logActivity(req, { action: 'CREATE', entityType: ENTITY, entityId: insp.id, summary: `Lập biên bản ${insp.minutesNo} (phiếu ${insp.code})` }, tx);
  });
  res.json(await prisma.installationInspection.findUniqueOrThrow({ where: { id: insp.id } }));
});

/**
 * Tính lại trạng thái ký của biên bản và của các vị trí trong phiếu:
 *  - Nghiệm thu nội bộ ký đủ → vị trí "Đã ký nội bộ".
 *  - Nghiệm thu tư vấn ký đủ (có tư vấn) → vị trí Đạt TVGS chuyển "Đã ký đủ các bên".
 */
async function recomputeSigns(req: Request, tx: Tx, inspectionId: string) {
  const insp = await tx.installationInspection.findUniqueOrThrow({ where: { id: inspectionId }, include: { rounds: { include: { position: true } } } });
  const sigs = await tx.signature.findMany({ where: { entityType: ENTITY, entityId: inspectionId, voidedAt: null } });
  const to = signStatusFrom(insp.signStatus !== 'NOT_CREATED', [...new Set(sigs.map((s) => s.signRole))], signRolesFor(req.ctx!.project, insp.stage));
  if (to !== insp.signStatus) {
    await tx.installationInspection.update({ where: { id: insp.id }, data: { signStatus: to } });
    await recordStatusChange(req, { projectId: insp.projectId, entityType: ENTITY, entityId: insp.id, field: 'signStatus', from: insp.signStatus, to }, tx);
  }
  const positions = new Map(insp.rounds.map((r) => [r.positionId, r.position]));
  for (const p of positions.values()) {
    if (insp.stage === 'INTERNAL') {
      if (to === 'SIGNED_ALL' && SIGN_RANK[p.signStatus] < SIGN_RANK.SIGNED_INTERNAL) await setSign(req, tx, p.id, 'SIGNED_INTERNAL', `Biên bản nội bộ ${insp.minutesNo} đã ký đủ`);
      if (to !== 'SIGNED_ALL' && p.signStatus === 'SIGNED_INTERNAL') await setSign(req, tx, p.id, 'CREATED_UNSIGNED', `Biên bản nội bộ ${insp.minutesNo} không còn đủ chữ ký`);
    }
    if (insp.stage === 'SUPERVISOR') {
      if (to === 'SIGNED_ALL' && p.qualityStatus === 'SUPERVISOR_PASSED' && p.signStatus !== 'SIGNED_ALL') await setSign(req, tx, p.id, 'SIGNED_ALL', `Biên bản tư vấn ${insp.minutesNo} đã ký đủ các bên`);
      if (to !== 'SIGNED_ALL' && p.signStatus === 'SIGNED_ALL') await setSign(req, tx, p.id, 'SIGNED_INTERNAL', `Biên bản tư vấn ${insp.minutesNo} không còn đủ chữ ký`);
    }
  }
  await tx.documentReference.updateMany({ where: { entityType: ENTITY, entityId: inspectionId }, data: { isOpen: to !== 'SIGNED_ALL' } });
  return to;
}

const signatureSchema = z.object({
  signerName: z.string().trim().min(1, 'Nhập người ký'),
  organization: optionalString,
  signRole: z.string().trim().min(1, 'Chọn vai trò ký'),
  signedAt: optionalDate,
  method: z.enum(['WET_SCAN', 'IN_SYSTEM']).default('WET_SCAN'),
  note: optionalString,
});

installationsRouter.post('/installation-inspections/:id/signatures', requirePerm('INSPECTION_CREATE'), formOnly, async (req, res) => {
  const insp = await loadInspection(req, param(req, 'id'));
  assertActive(insp);
  const data = signatureSchema.parse(parsePayload(req));
  if (!data.signedAt) throw badRequest('Nhập ngày ký');
  if (insp.signStatus === 'NOT_CREATED') throw blocked('Chưa lập biên bản', [{ code: 'noMinutes', message: 'Lập biên bản trước khi ghi nhận chữ ký', link: link(insp.id) }]);
  const staged = await stageFiles(req.file ? [req.file] : []);
  const out = await prisma
    .$transaction(async (tx) => {
      const ids = await staged.save(tx, insp.projectId, ENTITY, insp.id, 'MINUTES', req.user!.id);
      const s = await tx.signature.create({
        data: { projectId: insp.projectId, entityType: ENTITY, entityId: insp.id, signerName: data.signerName, organization: data.organization ?? null, signRole: data.signRole, signedAt: data.signedAt!, method: data.method, note: data.note ?? null, attachmentId: ids[0] ?? null, recordedById: req.user!.id },
      });
      const status = await recomputeSigns(req, tx, insp.id);
      await logActivity(req, { action: 'SIGN', entityType: ENTITY, entityId: insp.id, summary: `Ghi nhận chữ ký ${data.signerName} (${SIGN_ROLES[data.signRole] ?? data.signRole}) — biên bản ${insp.minutesNo}`, after: data }, tx);
      return { signature: s, signStatus: status };
    })
    .catch(async (e) => {
      await staged.cleanup();
      throw e;
    });
  res.status(201).json(out);
});

installationsRouter.post('/installation-inspections/:id/signatures/:sid/void', requirePerm('VOID_SIGNED'), async (req, res) => {
  const insp = await loadInspection(req, param(req, 'id'));
  assertActive(insp);
  const { reason } = z.object({ reason: z.string().trim().min(3, 'Nhập lý do') }).parse(req.body);
  const sig = await prisma.signature.findFirst({ where: { id: param(req, 'sid'), entityType: ENTITY, entityId: insp.id, voidedAt: null } });
  if (!sig) throw notFound();
  const status = await prisma.$transaction(async (tx) => {
    await tx.signature.update({ where: { id: sig.id }, data: { voidedAt: new Date(), voidReason: reason } });
    const s = await recomputeSigns(req, tx, insp.id);
    await logActivity(req, { action: 'VOID', entityType: ENTITY, entityId: insp.id, summary: `Huỷ chữ ký ${sig.signerName} — biên bản ${insp.minutesNo}: ${reason}` }, tx);
    return s;
  });
  res.json({ signStatus: status });
});

// ═════════════════════ Thao tác chất lượng trên vị trí ═════════════════════

const qualityActionSchema = z.object({ action: z.enum(['REQUEST_INTERNAL', 'CORRECT']), reason: optionalString });

/**
 *  REQUEST_INTERNAL: Chưa kiểm tra → Chờ nghiệm thu nội bộ (QA/QC, Giám sát hiện trường), khi thi công Đã lắp đặt.
 *  CORRECT: Admin sửa nhầm — về trạng thái trước theo lịch sử, bắt buộc lý do.
 */
installationsRouter.post('/positions/:id/quality', async (req, res) => {
  const ctx = req.ctx!;
  const body = qualityActionSchema.parse(req.body);
  const p = await prisma.productPosition.findFirst({ where: { id: param(req, 'id'), projectId: ctx.project.id, voidedAt: null } });
  if (!p) throw notFound('Không tìm thấy vị trí');
  if (body.action === 'REQUEST_INTERNAL') {
    ctx.require('CHECKLIST_FILL');
    const missing: MissingCondition[] = [];
    if (p.qualityStatus !== 'NOT_INSPECTED') missing.push({ code: 'qualityState', message: `Trạng thái chất lượng hiện là "${QUALITY_LABEL[p.qualityStatus]}"` });
    if (p.constructionStatus !== 'INSTALLED') missing.push({ code: 'notInstalled', message: 'Thi công chưa ở trạng thái Đã lắp đặt', link: positionLink(p.id) });
    if (missing.length) throw blocked('Chưa đủ điều kiện yêu cầu nghiệm thu nội bộ', missing);
    await prisma.$transaction(async (tx) => {
      await setQuality(req, tx, p, 'AWAITING_INTERNAL', body.reason ?? 'Yêu cầu nghiệm thu nội bộ');
      await logActivity(req, { action: 'STATUS', entityType: 'position', entityId: p.id, summary: `${p.code}: yêu cầu nghiệm thu nội bộ` }, tx);
    });
  } else {
    ctx.require('STATUS_CORRECTION');
    if (!body.reason || body.reason.length < 3) throw blocked('Thiếu lý do', [{ code: 'reason', message: 'Nhập lý do sửa nhầm' }]);
    const last = await prisma.approvalHistory.findFirst({ where: { entityType: 'position', entityId: p.id, field: 'qualityStatus', toStatus: p.qualityStatus }, orderBy: { createdAt: 'desc' } });
    if (!last?.fromStatus) throw conflict('Không có trạng thái trước để quay về');
    await prisma.$transaction(async (tx) => {
      await setQuality(req, tx, p, last.fromStatus as QualityStatus, `Sửa nhầm: ${body.reason}`, true);
      await logActivity(req, { action: 'STATUS', entityType: 'position', entityId: p.id, summary: `${p.code}: sửa nhầm chất lượng ${QUALITY_LABEL[p.qualityStatus]} → ${QUALITY_LABEL[last.fromStatus as QualityStatus]}: ${body.reason}` }, tx);
    });
  }
  res.json(await prisma.productPosition.findUniqueOrThrow({ where: { id: p.id } }));
});

/** Các lần kiểm tra của một vị trí (dòng thời gian ở trang chi tiết vị trí). */
installationsRouter.get('/positions/:id/rounds', async (req, res) => {
  const items = await prisma.inspectionRound.findMany({
    where: { positionId: param(req, 'id'), projectId: req.ctx!.project.id },
    include: { inspection: { select: { id: true, code: true, stage: true, minutesNo: true, signStatus: true, voidedAt: true, inspectionDate: true } }, items: { select: { passed: true } } },
    orderBy: [{ createdAt: 'asc' }],
  });
  res.json({
    items: items.map((r) => ({ ...r, failedItems: r.items.filter((i) => i.passed === false).length, items: undefined })),
  });
});

/**
 * Thống kê nghiệm thu lắp đặt cho Dashboard (mục 6.4, 8): tỷ lệ đạt ngay lần đầu và sau khắc phục (nghiệm thu nội bộ),
 * theo phạm vi vị trí (Block / tầng / hạng mục) và khoảng ngày kiểm tra.
 */
export async function installationStats(projectId: string, f: ReportFilter = {}) {
  const range = dateRange(f);
  const roundBase: Prisma.InspectionRoundWhereInput = {
    projectId,
    kind: 'CHECK',
    position: positionScope(projectId, f),
    inspection: { voidedAt: null, ...(range ? { inspectionDate: range } : {}) },
  };
  const [first, later, inspections, openRounds, byStage] = await Promise.all([
    prisma.inspectionRound.groupBy({ by: ['result'], where: { ...roundBase, roundNo: 1, inspection: { ...(roundBase.inspection as object), stage: 'INTERNAL' }, result: { not: 'PENDING' } }, _count: true }),
    prisma.inspectionRound.groupBy({ by: ['result'], where: { ...roundBase, roundNo: { gt: 1 }, inspection: { ...(roundBase.inspection as object), stage: 'INTERNAL' }, result: { not: 'PENDING' } }, _count: true }),
    prisma.installationInspection.count({ where: { projectId, voidedAt: null, ...(range ? { inspectionDate: range } : {}), rounds: { some: { position: positionScope(projectId, f) } } } }),
    prisma.inspectionRound.count({ where: { projectId, result: 'PENDING', position: positionScope(projectId, f), inspection: { voidedAt: null } } }),
    prisma.installationInspection.groupBy({ by: ['stage'], where: { projectId, voidedAt: null, ...(range ? { inspectionDate: range } : {}), rounds: { some: { position: positionScope(projectId, f) } } }, _count: true }),
  ]);
  const rate = (rows: { result: string; _count: number }[]) => {
    const pass = rows.find((r) => r.result === 'PASS')?._count ?? 0;
    const total = rows.reduce((s, r) => s + r._count, 0);
    return { pass, fail: total - pass, total, rate: total ? Math.round((pass / total) * 1000) / 10 : null };
  };
  return { inspections, openRounds, firstPass: rate(first), afterFix: rate(later), byStage: Object.fromEntries(byStage.map((r) => [r.stage, r._count])) };
}

export type { ProductPosition };
