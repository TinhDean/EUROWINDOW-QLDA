import { Router, type Request } from 'express';
import { z } from 'zod';
import { DefectSource, DefectStatus, Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { requirePerm } from '../middleware/auth.js';
import { logActivity, recordStatusChange } from '../lib/audit.js';
import { optionalDate, optionalString, pagination, param, q } from '../lib/http.js';
import { badRequest, blocked, conflict, forbidden, notFound, type MissingCondition } from '../lib/errors.js';
import { formOnly } from '../lib/upload.js';
import { parsePayload } from '../lib/requestFiles.js';
import { notify } from '../lib/documents.js';
import { dateRange, parseReportFilter, type ReportFilter } from '../lib/progress.js';
import {
  CRITICAL_SEVERITY_CODE,
  DEFECT_STATUS_LABEL,
  OPEN_STATUSES,
  PENDING_FIX_STATUSES,
  RULES,
  SOURCE_LABEL,
  defaultDueDate,
  isOverdue,
  missingForCreate,
  missingForDefectAction,
  targetFor,
  type DefectAction,
} from '../lib/defectWorkflow.js';

export const defectsRouter = Router({ mergeParams: true });
type Tx = Prisma.TransactionClient;
const link = (id: string) => `/defects/${id}`;

export const defectInclude = {
  position: {
    select: {
      id: true,
      code: true,
      qualityStatus: true,
      block: { select: { id: true, code: true } },
      floor: { select: { id: true, code: true, name: true } },
      area: { select: { id: true, code: true } },
      productType: { select: { code: true, workItem: { select: { id: true, code: true, name: true } } } },
    },
  },
  type: { select: { id: true, code: true, name: true, groupName: true } },
  severity: { select: { id: true, code: true, name: true } },
  responsibleOrg: { select: { id: true, name: true, type: true } },
  assignee: { select: { id: true, fullName: true } },
  round: { select: { id: true, roundNo: true, kind: true, inspection: { select: { id: true, code: true, stage: true } } } },
} satisfies Prisma.DefectInclude;

// ═════════════════════ Danh sách, thống kê ═════════════════════

export function listWhere(req: Request): Prisma.DefectWhereInput {
  const search = q(req, 'search');
  const statuses = q(req, 'status')?.split(',') as DefectStatus[] | undefined;
  const now = new Date();
  const and: Prisma.DefectWhereInput[] = [];
  if (search) {
    and.push({
      OR: [
        { code: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
        { locationNote: { contains: search, mode: 'insensitive' } },
        { position: { code: { contains: search, mode: 'insensitive' } } },
      ],
    });
  }
  if (q(req, 'overdue') === 'true') and.push({ dueDate: { lt: now }, status: { in: PENDING_FIX_STATUSES } });
  if (q(req, 'open') === 'true') and.push({ status: { in: OPEN_STATUSES } });
  const from = q(req, 'from');
  const to = q(req, 'to');
  return {
    projectId: req.ctx!.project.id,
    ...(q(req, 'includeVoided') === 'true' || statuses?.includes('VOIDED') ? {} : { voidedAt: null }),
    ...(statuses ? { status: { in: statuses } } : {}),
    ...(q(req, 'severityId') ? { severityId: q(req, 'severityId') } : {}),
    ...(q(req, 'severityCode') ? { severity: { code: q(req, 'severityCode') } } : {}),
    ...(q(req, 'typeId') ? { typeId: q(req, 'typeId') } : {}),
    ...(q(req, 'source') ? { source: q(req, 'source') as DefectSource } : {}),
    ...(q(req, 'responsibleOrgId') ? { responsibleOrgId: q(req, 'responsibleOrgId') } : {}),
    ...(q(req, 'assigneeId') ? { assigneeId: q(req, 'assigneeId') } : {}),
    ...(q(req, 'positionId') ? { positionId: q(req, 'positionId') } : {}),
    ...(q(req, 'roundId') ? { roundId: q(req, 'roundId') } : {}),
    ...(q(req, 'inspectionId') ? { inspectionId: q(req, 'inspectionId') } : {}),
    ...(q(req, 'blocking') === 'true' ? { blocksSubmission: true } : {}),
    ...(q(req, 'blockId') || q(req, 'floorId') || q(req, 'areaId') || q(req, 'workItemId')
      ? {
          position: {
            ...(q(req, 'blockId') ? { blockId: q(req, 'blockId') } : {}),
            ...(q(req, 'floorId') ? { floorId: q(req, 'floorId') } : {}),
            ...(q(req, 'areaId') ? { areaId: q(req, 'areaId') } : {}),
            ...(q(req, 'workItemId') ? { productType: { workItemId: q(req, 'workItemId') } } : {}),
          },
        }
      : {}),
    ...(from || to ? { detectedAt: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(`${to}T23:59:59`) } : {}) } } : {}),
    ...(and.length ? { AND: and } : {}),
  };
}

defectsRouter.get('/defects', async (req, res) => {
  const { skip, take, page, pageSize } = pagination(req);
  const where = listWhere(req);
  const sort = q(req, 'sort');
  const orderBy: Prisma.DefectOrderByWithRelationInput[] =
    sort === 'position'
      ? [{ position: { block: { sortOrder: 'asc' } } }, { position: { floor: { sortOrder: 'asc' } } }, { position: { area: { sortOrder: 'asc' } } }, { position: { code: 'asc' } }]
      : sort === 'due'
        ? [{ dueDate: 'asc' }, { code: 'asc' }]
        : [{ detectedAt: 'desc' }, { code: 'desc' }];
  const [items, total] = await Promise.all([prisma.defect.findMany({ where, include: defectInclude, orderBy, skip, take }), prisma.defect.count({ where })]);
  res.json({ items: items.map((d) => ({ ...d, overdue: isOverdue(d) })), total, page, pageSize });
});

/**
 * Dữ liệu thô cho thống kê lỗi — MỘT câu SQL có JOIN thay cho findMany lồng quan hệ.
 * (Prisma tải quan hệ lồng bằng nhiều truy vấn IN với hàng nghìn id: ~300 ms ở dự án 2.000 lỗi;
 * JOIN trực tiếp ~30 ms.) Điều kiện lọc giống hệt positionScope + khoảng ngày phát hiện, nên số liệu
 * vẫn khớp với danh sách lỗi khi bấm vào (kiểm thử giai đoạn 6).
 */
async function defectStatRows(projectId: string, f: ReportFilter) {
  const range = dateRange(f);
  const cond = [
    Prisma.sql`d."projectId" = ${projectId}`,
    Prisma.sql`d."voidedAt" IS NULL`,
    Prisma.sql`p."projectId" = ${projectId}`,
    Prisma.sql`p."voidedAt" IS NULL`,
    ...(f.blockId ? [Prisma.sql`p."blockId" = ${f.blockId}`] : []),
    ...(f.floorId ? [Prisma.sql`p."floorId" = ${f.floorId}`] : []),
    ...(f.workItemId ? [Prisma.sql`pt."workItemId" = ${f.workItemId}`] : []),
    ...(range?.gte ? [Prisma.sql`d."detectedAt" >= ${range.gte}`] : []),
    ...(range?.lte ? [Prisma.sql`d."detectedAt" <= ${range.lte}`] : []),
  ];
  const raw = await prisma.$queryRaw<
    {
      status: DefectStatus;
      dueDate: Date | null;
      detectedAt: Date;
      closedAt: Date | null;
      lastRecheckAt: Date | null;
      lastRecheckResult: string | null;
      blocksSubmission: boolean;
      fixCount: number;
      responsibleText: string | null;
      typeName: string | null;
      sevCode: string;
      sevName: string;
      orgName: string | null;
      blockCode: string;
      floorCode: string;
      workItemName: string;
    }[]
  >`
    SELECT d.status, d."dueDate", d."detectedAt", d."closedAt", d."lastRecheckAt", d."lastRecheckResult",
           d."blocksSubmission", d."fixCount", d."responsibleText",
           t.name AS "typeName", s.code AS "sevCode", s.name AS "sevName", o.name AS "orgName",
           b.code AS "blockCode", fl.code AS "floorCode", wi.name AS "workItemName"
    FROM "Defect" d
    JOIN "ProductPosition" p ON p.id = d."positionId"
    JOIN "Block" b ON b.id = p."blockId"
    JOIN "Floor" fl ON fl.id = p."floorId"
    JOIN "ProductType" pt ON pt.id = p."productTypeId"
    JOIN "Category" wi ON wi.id = pt."workItemId"
    JOIN "Category" s ON s.id = d."severityId"
    LEFT JOIN "Category" t ON t.id = d."typeId"
    LEFT JOIN "Organization" o ON o.id = d."responsibleOrgId"
    WHERE ${Prisma.join(cond, ' AND ')}`;
  // Giữ đúng hình dạng cũ để phần tính toán bên dưới không đổi
  return raw.map((r) => ({
    ...r,
    voidedAt: null,
    type: r.typeName ? { name: r.typeName } : null,
    severity: { code: r.sevCode, name: r.sevName },
    responsibleOrg: r.orgName ? { name: r.orgName } : null,
    position: { block: { code: r.blockCode }, floor: { code: r.floorCode }, productType: { workItem: { name: r.workItemName } } },
  }));
}

/** Thống kê lỗi (mục 7.4, 8): theo trạng thái, loại, mức độ, hạng mục, đơn vị, Block, tầng; thời gian khắc phục; xu hướng theo tuần. */
export async function defectStats(projectId: string, f: ReportFilter = {}) {
  const rows = await defectStatRows(projectId, f);
  const count = (key: (r: (typeof rows)[number]) => string | null | undefined) => {
    const m: Record<string, { total: number; open: number }> = {};
    for (const r of rows) {
      const k = key(r) ?? '—';
      m[k] ??= { total: 0, open: 0 };
      m[k].total++;
      if (OPEN_STATUSES.includes(r.status)) m[k].open++;
    }
    return m;
  };
  const byStatus = Object.fromEntries(Object.keys(DEFECT_STATUS_LABEL).map((s) => [s, rows.filter((r) => r.status === s).length]));
  const resolved = rows.filter((r) => (r.status === 'FIXED' || r.status === 'CLOSED') && (r.lastRecheckAt ?? r.closedAt));
  const avgFixDays = resolved.length
    ? Math.round((resolved.reduce((s, r) => s + ((r.lastRecheckAt ?? r.closedAt)!.getTime() - r.detectedAt.getTime()), 0) / resolved.length / 86_400_000) * 10) / 10
    : null;
  // Xu hướng mở / đóng theo tuần (8 tuần gần nhất)
  const weekStart = (d: Date) => {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
    return x.toISOString().slice(0, 10);
  };
  const weeks: string[] = [];
  for (let i = 7; i >= 0; i--) weeks.push(weekStart(new Date(Date.now() - i * 7 * 86_400_000)));
  const trend = weeks.map((w) => ({
    week: w,
    opened: rows.filter((r) => weekStart(r.detectedAt) === w).length,
    closed: rows.filter((r) => r.closedAt && weekStart(r.closedAt) === w).length,
  }));
  return {
    total: rows.length,
    byStatus,
    open: rows.filter((r) => OPEN_STATUSES.includes(r.status)).length,
    inProgress: byStatus.REPORTED + byStatus.IN_PROGRESS,
    overdue: rows.filter((r) => isOverdue(r)).length,
    criticalOpen: rows.filter((r) => r.severity.code === CRITICAL_SEVERITY_CODE && OPEN_STATUSES.includes(r.status)).length,
    blockingOpen: rows.filter((r) => r.blocksSubmission && OPEN_STATUSES.includes(r.status)).length,
    refixed: rows.filter((r) => r.fixCount > 0).length,
    avgFixDays,
    bySeverity: count((r) => r.severity.name),
    byType: count((r) => r.type?.name),
    byWorkItem: count((r) => r.position.productType.workItem.name),
    byResponsible: count((r) => r.responsibleOrg?.name ?? r.responsibleText),
    byBlock: count((r) => `Block ${r.position.block.code}`),
    byFloor: count((r) => `Block ${r.position.block.code} · ${r.position.floor.code}`),
    trend,
  };
}

defectsRouter.get('/defect-stats', async (req, res) => {
  res.json(await defectStats(req.ctx!.project.id, parseReportFilter(req.query as Record<string, unknown>)));
});

defectsRouter.get('/defects/:id', async (req, res) => {
  const d = await prisma.defect.findFirst({ where: { id: param(req, 'id'), projectId: req.ctx!.project.id }, include: { ...defectInclude, rechecks: { orderBy: { no: 'asc' } } } });
  if (!d) throw notFound('Không tìm thấy lỗi');
  const [history, attachments, templateItem, creator] = await Promise.all([
    prisma.approvalHistory.findMany({ where: { entityType: 'defect', entityId: d.id }, orderBy: { createdAt: 'desc' } }),
    prisma.attachment.groupBy({ by: ['kind'], where: { entityType: 'defect', entityId: d.id, voidedAt: null }, _count: true }),
    d.templateItemId ? prisma.checklistTemplateItem.findUnique({ where: { id: d.templateItemId }, select: { name: true, sourceClause: true } }) : null,
    d.createdById ? prisma.user.findUnique({ where: { id: d.createdById }, select: { fullName: true } }) : null,
  ]);
  res.json({ defect: { ...d, overdue: isOverdue(d) }, history, photos: Object.fromEntries(attachments.map((a) => [a.kind, a._count])), templateItem, createdByName: creator?.fullName });
});

// ═════════════════════ Tạo lỗi ═════════════════════

/**
 * Hạn khắc phục là một NGÀY: "2026-12-01" được hiểu là hết ngày 01/12 (23:59:59),
 * để lỗi chỉ thành quá hạn khi đã qua hết ngày hạn và cho phép đặt hạn ngay trong ngày phát hiện.
 */
const dueDateSchema = z
  .union([z.string(), z.null()])
  .optional()
  .transform((v, ctx) => {
    if (v === undefined) return undefined;
    if (v === null || v === '') return null;
    const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T23:59:59.999`) : new Date(v);
    if (Number.isNaN(d.getTime())) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Hạn khắc phục không hợp lệ' });
      return z.NEVER;
    }
    return d;
  });

const createSchema = z.object({
  positionId: z.string().uuid('Chọn vị trí').optional(),
  positionIds: z.array(z.string().uuid()).optional(), // tạo hàng loạt
  roundId: optionalString,
  templateItemId: optionalString,
  source: z.nativeEnum(DefectSource).default('INTERNAL'),
  typeId: optionalString,
  severityId: z.string().uuid('Chọn mức độ'),
  locationNote: optionalString,
  description: z.string().trim().min(1, 'Nhập mô tả lỗi'),
  measuredValue: z.number().nullable().optional(),
  cause: optionalString,
  responsibleOrgId: optionalString,
  responsibleText: optionalString,
  assigneeId: optionalString,
  detectedAt: optionalDate,
  dueDate: dueDateSchema,
  blocksSubmission: z.boolean().optional(),
});
type CreateInput = z.infer<typeof createSchema>;

async function validateRefs(req: Request, d: Partial<CreateInput>) {
  const projectId = req.ctx!.project.id;
  if (d.severityId) {
    const s = await prisma.category.findUnique({ where: { id: d.severityId } });
    if (!s || s.type !== 'DEFECT_SEVERITY') throw badRequest('Mức độ lỗi không hợp lệ');
  }
  if (d.typeId) {
    const t = await prisma.category.findUnique({ where: { id: d.typeId } });
    if (!t || t.type !== 'DEFECT_TYPE') throw badRequest('Loại lỗi không hợp lệ');
  }
  if (d.responsibleOrgId && !(await prisma.organization.findUnique({ where: { id: d.responsibleOrgId } }))) throw badRequest('Đơn vị chịu trách nhiệm không hợp lệ');
  if (d.assigneeId && !(await prisma.projectMember.findFirst({ where: { projectId, userId: d.assigneeId, active: true } }))) throw badRequest('Người xử lý phải là thành viên dự án');
  if (d.detectedAt && d.detectedAt.getTime() > Date.now() + 86_400_000) throw badRequest('Ngày phát hiện không được ở tương lai');
  if (d.dueDate && d.detectedAt && d.dueDate < d.detectedAt) throw badRequest('Hạn khắc phục phải sau ngày phát hiện');
}

async function nextCodes(tx: Tx, projectId: string, n: number) {
  const last = await tx.defect.findFirst({ where: { projectId }, orderBy: { code: 'desc' }, select: { code: true } });
  const start = last ? Number(last.code.replace(/\D/g, '')) + 1 : 1;
  return Array.from({ length: n }, (_, i) => `LO-${String(start + i).padStart(4, '0')}`);
}

/**
 * Tạo lỗi cho một hoặc nhiều vị trí (tạo hàng loạt, ví dụ khi một lô vật tư nghi vấn).
 * Mức Nghiêm trọng tự bật "Chặn trình tư vấn"; hạn khắc phục mặc định theo cấu hình mức độ của dự án.
 */
defectsRouter.post('/defects', requirePerm('DEFECT_CREATE'), formOnly, async (req, res) => {
  const ctx = req.ctx!;
  const data = createSchema.parse(parsePayload(req));
  const positionIds = [...new Set(data.positionIds?.length ? data.positionIds : data.positionId ? [data.positionId] : [])];
  const missing = missingForCreate({ positionId: positionIds[0], description: data.description, severityId: data.severityId });
  if (missing.length) throw blocked('Chưa đủ thông tin ghi nhận lỗi', missing);
  await validateRefs(req, data);
  const positions = await prisma.productPosition.findMany({ where: { id: { in: positionIds }, projectId: ctx.project.id, voidedAt: null } });
  if (positions.length !== positionIds.length) throw badRequest('Có vị trí không thuộc dự án');
  let round: { id: string; inspectionId: string; positionId: string; result: string } | null = null;
  if (data.roundId) {
    round = await prisma.inspectionRound.findFirst({ where: { id: data.roundId, projectId: ctx.project.id, inspection: { voidedAt: null } } });
    if (!round || positionIds.length !== 1 || round.positionId !== positionIds[0]) throw badRequest('Lần kiểm tra không khớp vị trí');
  }
  const severity = await prisma.category.findUniqueOrThrow({ where: { id: data.severityId } });
  const critical = severity.code === CRITICAL_SEVERITY_CODE;
  // Chỉ QA/QC (quyền kiểm tra lại, đóng lỗi) được tự bật chặn cho mức khác Nghiêm trọng
  if (data.blocksSubmission && !critical && !ctx.can('DEFECT_RECHECK_CLOSE')) throw forbidden('Chỉ QA/QC được bật "Chặn trình tư vấn" cho mức độ khác Nghiêm trọng');
  const detectedAt = data.detectedAt ?? new Date();
  const dueDate = data.dueDate ?? defaultDueDate(ctx.project, severity.code, detectedAt);
  const userId = req.user!.id;

  const created = await prisma
    .$transaction(async (tx) => {
      const codes = await nextCodes(tx, ctx.project.id, positions.length);
      const out = [];
      for (const [i, p] of positions.entries()) {
        const d = await tx.defect.create({
          data: {
            projectId: ctx.project.id,
            code: codes[i],
            positionId: p.id,
            inspectionId: round?.inspectionId ?? null,
            roundId: round?.id ?? null,
            templateItemId: data.templateItemId ?? null,
            source: data.source,
            typeId: data.typeId ?? null,
            severityId: data.severityId,
            locationNote: data.locationNote,
            description: data.description,
            measuredValue: data.measuredValue ?? null,
            cause: data.cause,
            responsibleOrgId: data.responsibleOrgId ?? null,
            responsibleText: data.responsibleText ?? null,
            assigneeId: data.assigneeId ?? null,
            detectedAt,
            dueDate,
            blocksSubmission: critical || !!data.blocksSubmission,
            createdById: userId,
            updatedById: userId,
          },
        });
        await recordStatusChange(req, { projectId: ctx.project.id, entityType: 'defect', entityId: d.id, field: 'status', from: null, to: 'NEW', note: `${SOURCE_LABEL[data.source]} — ${severity.name}: ${data.description}` }, tx);
        await logActivity(req, { action: 'CREATE', entityType: 'defect', entityId: d.id, summary: `Ghi nhận lỗi ${d.code} tại ${p.code} (${severity.name})`, after: data }, tx);
        out.push(d);
      }
      return out;
    });
  res.status(201).json(positions.length === 1 ? created[0] : { items: created, count: created.length });
});

// ═════════════════════ Sửa thông tin lỗi ═════════════════════

const updateSchema = createSchema.omit({ positionId: true, positionIds: true, roundId: true, templateItemId: true, source: true }).partial();

defectsRouter.put('/defects/:id', async (req, res) => {
  const ctx = req.ctx!;
  const before = await prisma.defect.findFirst({ where: { id: param(req, 'id'), projectId: ctx.project.id }, include: { severity: true } });
  if (!before) throw notFound();
  if (before.status === 'CLOSED' || before.status === 'VOIDED') throw conflict('Lỗi đã đóng hoặc đã huỷ, không sửa được');
  const data = updateSchema.parse(req.body);
  // Giao việc (đơn vị, người xử lý, hạn) cần quyền giao lỗi; người ghi nhận được sửa mô tả khi lỗi còn Mới phát hiện
  const assigns = data.responsibleOrgId !== undefined || data.responsibleText !== undefined || data.assigneeId !== undefined || data.dueDate !== undefined;
  if (assigns) ctx.require('DEFECT_ASSIGN');
  const describes = data.description !== undefined || data.locationNote !== undefined || data.cause !== undefined || data.typeId !== undefined || data.measuredValue !== undefined || data.severityId !== undefined;
  if (describes && !ctx.can('DEFECT_ASSIGN') && !(before.status === 'NEW' && before.createdById === req.user!.id)) throw forbidden();
  await validateRefs(req, { ...data, detectedAt: before.detectedAt });
  const severity = data.severityId ? await prisma.category.findUniqueOrThrow({ where: { id: data.severityId } }) : before.severity;
  const critical = severity.code === CRITICAL_SEVERITY_CODE;
  let blocksSubmission = before.blocksSubmission;
  if (data.blocksSubmission !== undefined) {
    if (!ctx.can('DEFECT_RECHECK_CLOSE')) throw forbidden('Chỉ QA/QC được bật / tắt "Chặn trình tư vấn"');
    if (critical && !data.blocksSubmission) throw badRequest('Lỗi Nghiêm trọng luôn chặn trình tư vấn');
    blocksSubmission = data.blocksSubmission;
  }
  if (critical) blocksSubmission = true;
  const d = await prisma.$transaction(async (tx) => {
    const u = await tx.defect.update({ where: { id: before.id }, data: { ...data, blocksSubmission, updatedById: req.user!.id } as Prisma.DefectUncheckedUpdateInput });
    await logActivity(req, { action: 'UPDATE', entityType: 'defect', entityId: before.id, summary: `Sửa lỗi ${before.code}`, before, after: data }, tx);
    if (data.assigneeId && data.assigneeId !== before.assigneeId) {
      await notify(tx, [data.assigneeId], { projectId: before.projectId, type: 'DEFECT_ASSIGNED', entityType: 'defect', entityId: before.id, link: link(before.id), message: `Bạn được giao xử lý lỗi ${before.code}: ${u.description}` });
    }
    return u;
  });
  res.json(d);
});

// ═════════════════════ Chuyển trạng thái ═════════════════════

const transitionSchema = z.object({
  action: z.enum(['REPORT', 'START', 'SUBMIT_FIX', 'RECHECK', 'CLOSE', 'VOID']),
  fixMeasure: optionalString,
  recheckResult: z.enum(['PASS', 'FAIL']).nullable().optional(),
  reason: optionalString,
  note: optionalString,
});


defectsRouter.post('/defects/:id/transition', formOnly, async (req, res) => {
  const ctx = req.ctx!;
  const body = transitionSchema.parse(parsePayload(req));
  const d = await prisma.defect.findFirst({ where: { id: param(req, 'id'), projectId: ctx.project.id }, include: { position: true } });
  if (!d) throw notFound('Không tìm thấy lỗi');
  const action = body.action as DefectAction;
  const to = targetFor(action, d.status, body.recheckResult ?? undefined);
  if (!to) {
    throw blocked(`Không được phép: "${DEFECT_STATUS_LABEL[d.status]}" → thao tác ${action}`, [{ code: 'invalidTransition', message: `Trạng thái "${DEFECT_STATUS_LABEL[d.status]}" không cho phép thao tác này theo bảng chuyển trạng thái lỗi` }]);
  }
  ctx.require(RULES[action].permission);
  const missing = missingForDefectAction(action, d, {
    fixMeasure: body.fixMeasure ?? d.fixMeasure,
    recheckResult: body.recheckResult ?? null,
    reason: body.reason ?? body.note,
  });
  if (missing.length) throw blocked('Chưa đủ điều kiện', missing.map((m) => ({ ...m, link: m.link ?? link(d.id) })));

  const userId = req.user!.id;
  const now = new Date();
  await prisma
    .$transaction(async (tx) => {
      // Chống ghi trùng: chỉ chuyển khi trạng thái vẫn đúng như lúc kiểm tra
      const g = await tx.defect.updateMany({ where: { id: d.id, status: d.status }, data: { status: to, statusAt: now, updatedById: userId } });
      if (g.count === 0) throw conflict('Lỗi vừa được người khác cập nhật. Vui lòng tải lại trang.');
      const data: Prisma.DefectUpdateInput = {};
      let note: string | null = body.note ?? null;
      if (action === 'SUBMIT_FIX') {
        Object.assign(data, { fixMeasure: body.fixMeasure ?? d.fixMeasure, fixReportedAt: now, fixReportedById: userId });
        note = `Biện pháp: ${body.fixMeasure ?? d.fixMeasure}`;
      }
      if (action === 'RECHECK') {
        const no = (await tx.defectRecheck.count({ where: { defectId: d.id } })) + 1;
        await tx.defectRecheck.create({ data: { defectId: d.id, no, result: body.recheckResult!, note: body.reason ?? body.note ?? null, checkedById: userId, checkedByName: req.user!.fullName } });
        Object.assign(data, { lastRecheckAt: now, lastRecheckById: userId, lastRecheckResult: body.recheckResult, ...(body.recheckResult === 'FAIL' ? { fixCount: { increment: 1 } } : {}) });
        note = `Kiểm tra lại lần ${no}: ${body.recheckResult === 'PASS' ? 'Đạt' : 'Không đạt'}${body.reason ? ` — ${body.reason}` : ''}`;
      }
      if (action === 'CLOSE') Object.assign(data, { closedAt: now, closedById: userId });
      if (action === 'VOID') {
        Object.assign(data, { voidedAt: now, voidReason: body.reason });
        note = `Huỷ: ${body.reason}`;
      }
      if (Object.keys(data).length) await tx.defect.update({ where: { id: d.id }, data });
      await recordStatusChange(req, { projectId: d.projectId, entityType: 'defect', entityId: d.id, field: 'status', from: d.status, to, note }, tx);
      await logActivity(req, { action: action === 'VOID' ? 'VOID' : action === 'RECHECK' || action === 'CLOSE' ? 'CONFIRM' : 'STATUS', entityType: 'defect', entityId: d.id, summary: `${d.code} (${d.position.code}): ${DEFECT_STATUS_LABEL[d.status]} → ${DEFECT_STATUS_LABEL[to]}`, after: body }, tx);
      // Thông báo cho người liên quan
      const msg = {
        REPORT: `Bạn được giao xử lý lỗi ${d.code} tại ${d.position.code}${d.dueDate ? `, hạn ${d.dueDate.toISOString().slice(0, 10)}` : ''}`,
        SUBMIT_FIX: `Lỗi ${d.code} tại ${d.position.code} đã khắc phục — chờ QA/QC kiểm tra lại`,
        RECHECK: body.recheckResult === 'FAIL' ? `Lỗi ${d.code} kiểm tra lại KHÔNG ĐẠT — cần khắc phục tiếp` : null,
      }[action as 'REPORT' | 'SUBMIT_FIX' | 'RECHECK'];
      const target = action === 'SUBMIT_FIX' ? [d.createdById] : [d.assigneeId];
      if (msg) await notify(tx, target.filter((u) => u !== userId), { projectId: d.projectId, type: `DEFECT_${action}`, entityType: 'defect', entityId: d.id, link: link(d.id), message: msg });
    });
  res.json(await prisma.defect.findUniqueOrThrow({ where: { id: d.id }, include: defectInclude }));
});

// ═════════════════════ Quá hạn ═════════════════════

/** Gửi thông báo quá hạn cho người xử lý và người ghi nhận (QA/QC) — mỗi lỗi một lần. */
export async function notifyOverdueDefects() {
  const overdue = await prisma.defect.findMany({
    where: { voidedAt: null, status: { in: PENDING_FIX_STATUSES }, dueDate: { lt: new Date() }, overdueNotifiedAt: null },
    include: { position: { select: { code: true } } },
    take: 500,
  });
  for (const d of overdue) {
    await prisma.$transaction(async (tx) => {
      await notify(tx, [d.assigneeId, d.createdById], { projectId: d.projectId, type: 'OVERDUE', entityType: 'defect', entityId: d.id, link: link(d.id), message: `Lỗi ${d.code} tại ${d.position.code} đã quá hạn khắc phục (${d.dueDate!.toISOString().slice(0, 10)})` });
      await tx.defect.update({ where: { id: d.id }, data: { overdueNotifiedAt: new Date() } });
    });
  }
  return overdue.length;
}

// ═════════════════════ Dùng chung với nghiệm thu lắp đặt ═════════════════════

/** Lỗi còn chặn trình tư vấn của các vị trí (chưa đóng, chưa huỷ, có cờ chặn). */
export async function openBlockingDefects(positionIds: string[], tx: Tx | typeof prisma = prisma) {
  return tx.defect.findMany({ where: { positionId: { in: positionIds }, voidedAt: null, blocksSubmission: true, status: { in: OPEN_STATUSES } }, select: { id: true, code: true, positionId: true } });
}

/** Lỗi (chưa huỷ) gắn với một lần kiểm tra. */
export async function roundDefects(roundId: string, tx: Tx | typeof prisma = prisma) {
  return tx.defect.findMany({ where: { roundId, voidedAt: null }, select: { id: true, code: true, status: true, source: true } });
}

export type { MissingCondition };
