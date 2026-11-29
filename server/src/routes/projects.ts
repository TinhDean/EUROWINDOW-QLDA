import { Router } from 'express';
import { z } from 'zod';
import { Prisma, ProjectRole, ProjectStatus } from '@prisma/client';
import { prisma } from '../db.js';
import { projectContext, requirePerm, requireSystemAdmin } from '../middleware/auth.js';
import { logActivity } from '../lib/audit.js';
import { optionalDate, optionalString, pagination, param, q } from '../lib/http.js';
import { badRequest, notFound } from '../lib/errors.js';
import { ACTIONS, DEFAULT_MATRIX, ROLE_LABELS, effectivePermissions } from '../lib/permissions.js';
import { validateRule } from '../lib/positionCode.js';
import { ensureApprovalCodes } from '../lib/documents.js';
import { documentStats } from './documents.js';
import { materialStats } from './materials.js';
import { installationStats } from './installations.js';
import { defectStats } from './defects.js';
import { PROGRESS_KEYS, PROGRESS_WHERE, parseReportFilter, positionScope, progressOf } from '../lib/progress.js';

export const projectsRouter = Router();

const projectInclude = {
  investor: { select: { id: true, name: true } },
  generalContractor: { select: { id: true, name: true } },
  facadeContractor: { select: { id: true, name: true } },
  supervisor: { select: { id: true, name: true } },
} satisfies Prisma.ProjectInclude;

// Danh sách dự án: chỉ dự án được gán (Admin hệ thống thấy tất cả)
projectsRouter.get('/', async (req, res) => {
  const user = req.user!;
  const where: Prisma.ProjectWhereInput = {
    voidedAt: null,
    ...(user.isAdmin ? {} : { members: { some: { userId: user.id, active: true } } }),
  };
  const items = await prisma.project.findMany({
    where,
    include: {
      ...projectInclude,
      members: { where: { userId: user.id }, select: { role: true, isLead: true } },
      _count: { select: { positions: { where: { voidedAt: null } }, blocks: true } },
    },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ items });
});

const projectSchema = z.object({
  code: z.string().trim().min(1, 'Nhập mã dự án').max(50),
  name: z.string().trim().min(1, 'Nhập tên dự án'),
  investorId: optionalString,
  generalContractorId: optionalString,
  facadeContractorId: optionalString,
  supervisorId: optionalString,
  startDate: optionalDate,
  endDate: optionalDate,
  status: z.nativeEnum(ProjectStatus).optional(),
  standards: optionalString,
  signWaitDays: z.number().int().min(1).nullable().optional(),
  approvalWaitDays: z.number().int().min(1).nullable().optional(),
  defectDueDays: z.record(z.string(), z.number().int().min(0)).nullable().optional(),
  positionCodeRule: z.string().trim().min(1).optional(),
  // Vai trò ký bắt buộc theo loại biên bản, ví dụ { material_inspection: ['PREPARED','SUPPLIER_REP','SUPERVISOR'] }
  requiredSignRoles: z.record(z.string(), z.array(z.string()).min(1, 'Chọn ít nhất một vai trò ký')).nullable().optional(),
  lotRequiresSupervisor: z.boolean().optional(),
  fieldTestWorkItems: z.array(z.string().trim().min(1)).optional(),
});

function checkProject(data: z.infer<typeof projectSchema> | Partial<z.infer<typeof projectSchema>>) {
  if (data.positionCodeRule) {
    const err = validateRule(data.positionCodeRule);
    if (err) throw badRequest(err);
  }
  if (data.startDate && data.endDate && data.startDate > data.endDate) throw badRequest('Ngày kết thúc phải sau ngày bắt đầu');
}

projectsRouter.post('/', requireSystemAdmin, async (req, res) => {
  const data = projectSchema.parse(req.body);
  checkProject(data);
  const project = await prisma.project.create({
    data: {
      ...data,
      defectDueDays: data.defectDueDays ?? undefined,
      requiredSignRoles: data.requiredSignRoles ?? undefined,
      createdById: req.user!.id,
      updatedById: req.user!.id,
    },
    include: projectInclude,
  });
  await ensureApprovalCodes(project.id);
  await logActivity(req, { projectId: project.id, action: 'CREATE', entityType: 'project', entityId: project.id, summary: `Tạo dự án ${project.code}`, after: data });
  res.status(201).json(project);
});

// ───── Các route theo dự án ─────
const p = Router({ mergeParams: true });
projectsRouter.use('/:projectId', projectContext, p);

p.get('/', async (req, res) => {
  const ctx = req.ctx!;
  const project = await prisma.project.findUniqueOrThrow({ where: { id: ctx.project.id }, include: projectInclude });
  res.json({
    project,
    myRole: ctx.member?.role ?? null,
    isLead: ctx.member?.isLead ?? false,
    permissions: effectivePermissions(ctx.member, req.user!.isAdmin),
  });
});

p.put('/', requirePerm('PROJECT_SETTINGS'), async (req, res) => {
  const data = projectSchema.partial().parse(req.body);
  checkProject({ ...data, startDate: data.startDate ?? req.ctx!.project.startDate, endDate: data.endDate ?? req.ctx!.project.endDate });
  const before = req.ctx!.project;
  const project = await prisma.project.update({
    where: { id: before.id },
    data: {
      ...data,
      defectDueDays: data.defectDueDays === null ? undefined : data.defectDueDays,
      requiredSignRoles: data.requiredSignRoles === null ? Prisma.DbNull : data.requiredSignRoles,
      updatedById: req.user!.id,
    },
    include: projectInclude,
  });
  await logActivity(req, { action: 'UPDATE', entityType: 'project', entityId: project.id, summary: `Cập nhật dự án ${project.code}`, before, after: data });
  res.json(project);
});

// Thống kê nhanh cho Dashboard giai đoạn 1 (đếm theo vị trí sản phẩm)
p.get('/stats', async (req, res) => {
  const projectId = req.ctx!.project.id;
  // Bộ lọc chung của Dashboard: Block, tầng, hạng mục (áp cho vị trí) + khoảng ngày (áp cho phiếu, lỗi, hồ sơ)
  const f = parseReportFilter(req.query as Record<string, unknown>);
  const where = positionScope(projectId, f);
  const [total, areas, bySite, byConstruction, byQuality, bySign, blocks, floors, statuses, blockRows] = await Promise.all([
    prisma.productPosition.count({ where }),
    prisma.area.count({ where: { projectId, ...(f.blockId ? { blockId: f.blockId } : {}), ...(f.floorId ? { floorId: f.floorId } : {}) } }),
    prisma.productPosition.groupBy({ by: ['siteStatus'], where, _count: true }),
    prisma.productPosition.groupBy({ by: ['constructionStatus'], where, _count: true }),
    prisma.productPosition.groupBy({ by: ['qualityStatus'], where, _count: true }),
    prisma.productPosition.groupBy({ by: ['signStatus'], where, _count: true }),
    prisma.block.count({ where: { projectId } }),
    prisma.floor.count({ where: { projectId, ...(f.blockId ? { blockId: f.blockId } : {}) } }),
    prisma.productPosition.findMany({ where, select: { blockId: true, siteStatus: true, constructionStatus: true, qualityStatus: true, signStatus: true } }),
    prisma.block.findMany({ where: { projectId }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }], select: { id: true, code: true, name: true } }),
  ]);
  // Đếm theo nhóm tiến độ bằng CHÍNH điều kiện lọc mà danh sách dùng (PROGRESS_WHERE) → luôn khớp khi bấm vào
  const progressCounts = await Promise.all(PROGRESS_KEYS.map((k) => prisma.productPosition.count({ where: { AND: [where, PROGRESS_WHERE[k]] } })));
  const progress = Object.fromEntries(PROGRESS_KEYS.map((k, i) => [k, progressCounts[i]]));
  const toMap = <K extends string>(rows: { _count: number }[], key: K) => Object.fromEntries(rows.map((r) => [(r as unknown as Record<K, string>)[key], r._count]));
  const byBlockProgress = new Map<string, Record<string, number>>();
  for (const p of statuses) {
    const m = byBlockProgress.get(p.blockId) ?? {};
    const k = progressOf(p);
    m[k] = (m[k] ?? 0) + 1;
    byBlockProgress.set(p.blockId, m);
  }
  const [documents, materials, installation, defects] = await Promise.all([
    documentStats(projectId, req.ctx!.project, f),
    materialStats(projectId, f),
    installationStats(projectId, f),
    defectStats(projectId, f),
  ]);
  res.json({
    filter: f,
    documents,
    materials,
    installation,
    defects,
    total,
    areas,
    blocks,
    floors,
    completed: progress.COMPLETED,
    progress,
    site: toMap(bySite, 'siteStatus'),
    construction: toMap(byConstruction, 'constructionStatus'),
    quality: toMap(byQuality, 'qualityStatus'),
    sign: toMap(bySign, 'signStatus'),
    byBlock: blockRows.filter((b) => !f.blockId || b.id === f.blockId).map((b) => ({ ...b, progress: byBlockProgress.get(b.id) ?? {} })),
  });
});

// ───── Thành viên dự án ─────

p.get('/members', async (req, res) => {
  const items = await prisma.projectMember.findMany({
    where: { projectId: req.ctx!.project.id },
    include: { user: { select: { id: true, fullName: true, email: true, phone: true, status: true, organization: { select: { name: true } } } } },
    orderBy: [{ active: 'desc' }, { role: 'asc' }],
  });
  res.json({ items, roleLabels: ROLE_LABELS, actions: ACTIONS, defaultMatrix: DEFAULT_MATRIX });
});

const grantSchema = z.union([z.boolean(), z.literal('own'), z.literal('lead')]);
const memberSchema = z.object({
  userId: z.string().uuid(),
  role: z.nativeEnum(ProjectRole),
  isLead: z.boolean().default(false),
  active: z.boolean().optional(),
  permissionOverrides: z.record(z.enum(ACTIONS), grantSchema).nullable().optional(),
});

p.post('/members', requirePerm('PROJECT_SETTINGS'), async (req, res) => {
  const data = memberSchema.parse(req.body);
  const projectId = req.ctx!.project.id;
  const existing = await prisma.projectMember.findUnique({ where: { projectId_userId: { projectId, userId: data.userId } } });
  const payload = { role: data.role, isLead: data.isLead, active: true, permissionOverrides: data.permissionOverrides ?? undefined };
  const member = existing
    ? await prisma.projectMember.update({ where: { id: existing.id }, data: payload })
    : await prisma.projectMember.create({ data: { ...payload, projectId, userId: data.userId, createdById: req.user!.id } });
  await logActivity(req, { action: existing ? 'UPDATE' : 'CREATE', entityType: 'project_member', entityId: member.id, summary: `Gán vai trò ${ROLE_LABELS[data.role]}`, before: existing, after: payload });
  res.status(existing ? 200 : 201).json(member);
});

p.put('/members/:memberId', requirePerm('PROJECT_SETTINGS'), async (req, res) => {
  const id = param(req, 'memberId');
  const data = memberSchema.omit({ userId: true }).partial().parse(req.body);
  const before = await prisma.projectMember.findFirst({ where: { id, projectId: req.ctx!.project.id } });
  if (!before) throw notFound();
  const member = await prisma.projectMember.update({
    where: { id },
    data: {
      ...data,
      permissionOverrides: data.permissionOverrides === null ? {} : data.permissionOverrides,
    },
  });
  await logActivity(req, { action: 'UPDATE', entityType: 'project_member', entityId: id, summary: data.active === false ? 'Gỡ thành viên khỏi dự án' : 'Cập nhật vai trò thành viên', before, after: data });
  res.json(member);
});

// Danh sách người dùng có thể thêm vào dự án (chỉ người có quyền quản trị dự án)
p.get('/assignable-users', requirePerm('PROJECT_SETTINGS'), async (req, res) => {
  const search = q(req, 'search');
  const items = await prisma.user.findMany({
    where: {
      status: 'ACTIVE',
      ...(search ? { OR: [{ fullName: { contains: search, mode: 'insensitive' } }, { email: { contains: search, mode: 'insensitive' } }] } : {}),
    },
    select: { id: true, fullName: true, email: true },
    orderBy: { fullName: 'asc' },
    take: 50,
  });
  res.json({ items });
});

// ───── Nhật ký thao tác (chỉ đọc) ─────
p.get('/activity', requirePerm('REPORT_VIEW'), async (req, res) => {
  const { skip, take, page, pageSize } = pagination(req);
  const entityType = q(req, 'entityType');
  const entityId = q(req, 'entityId');
  const action = q(req, 'action');
  const userId = q(req, 'userId');
  const where: Prisma.ActivityLogWhereInput = {
    projectId: req.ctx!.project.id,
    ...(entityType ? { entityType } : {}),
    ...(entityId ? { entityId } : {}),
    ...(action ? { action } : {}),
    ...(userId ? { userId } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.activityLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take }),
    prisma.activityLog.count({ where }),
  ]);
  res.json({ items, total, page, pageSize });
});

// Lịch sử chuyển trạng thái của một đối tượng
p.get('/history/:entityType/:entityId', async (req, res) => {
  const items = await prisma.approvalHistory.findMany({
    where: { projectId: req.ctx!.project.id, entityType: param(req, 'entityType'), entityId: param(req, 'entityId') },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ items });
});

export { p as projectScopedRouter };
