import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { OrganizationType, UserStatus, type Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { requireSystemAdmin } from '../middleware/auth.js';
import { logActivity } from '../lib/audit.js';
import { optionalString, pagination, param, q } from '../lib/http.js';
import { badRequest } from '../lib/errors.js';

export const usersRouter = Router();
export const organizationsRouter = Router();

const userSelect = {
  id: true,
  fullName: true,
  email: true,
  phone: true,
  status: true,
  isAdmin: true,
  lastLoginAt: true,
  createdAt: true,
  organization: { select: { id: true, name: true, type: true } },
  memberships: {
    where: { active: true },
    select: { id: true, role: true, isLead: true, project: { select: { id: true, code: true, name: true } } },
  },
} satisfies Prisma.UserSelect;

usersRouter.use(requireSystemAdmin);

usersRouter.get('/', async (req, res) => {
  const { skip, take, page, pageSize } = pagination(req);
  const search = q(req, 'search');
  const where: Prisma.UserWhereInput = search
    ? { OR: [{ fullName: { contains: search, mode: 'insensitive' } }, { email: { contains: search, mode: 'insensitive' } }] }
    : {};
  const [items, total] = await Promise.all([
    prisma.user.findMany({ where, select: userSelect, orderBy: { fullName: 'asc' }, skip, take }),
    prisma.user.count({ where }),
  ]);
  res.json({ items, total, page, pageSize });
});

const userSchema = z.object({
  fullName: z.string().trim().min(1, 'Nhập họ tên'),
  email: z.string().trim().toLowerCase().email('Email không hợp lệ'),
  phone: optionalString,
  organizationId: optionalString,
  isAdmin: z.boolean().default(false),
  status: z.nativeEnum(UserStatus).default('ACTIVE'),
  password: z.string().min(8, 'Mật khẩu tối thiểu 8 ký tự').optional(),
});

usersRouter.post('/', async (req, res) => {
  const data = userSchema.parse(req.body);
  if (!data.password) throw badRequest('Nhập mật khẩu ban đầu');
  const { password, ...rest } = data;
  const user = await prisma.user.create({
    data: { ...rest, passwordHash: await bcrypt.hash(password, 10) },
    select: userSelect,
  });
  await logActivity(req, { action: 'CREATE', entityType: 'user', entityId: user.id, summary: `Tạo người dùng ${user.email}`, after: rest });
  res.status(201).json(user);
});

usersRouter.put('/:id', async (req, res) => {
  const id = param(req, 'id');
  const data = userSchema.partial().parse(req.body);
  const before = await prisma.user.findUniqueOrThrow({ where: { id }, select: { fullName: true, email: true, phone: true, status: true, isAdmin: true, organizationId: true } });
  if (id === req.user!.id && (data.isAdmin === false || data.status === 'LOCKED')) {
    throw badRequest('Không thể tự gỡ quyền Admin hoặc tự khoá tài khoản của mình');
  }
  const { password, ...rest } = data;
  const user = await prisma.user.update({
    where: { id },
    data: { ...rest, ...(password ? { passwordHash: await bcrypt.hash(password, 10) } : {}) },
    select: userSelect,
  });
  await logActivity(req, {
    action: 'UPDATE',
    entityType: 'user',
    entityId: id,
    summary: password ? `Cập nhật người dùng ${user.email} (đặt lại mật khẩu)` : `Cập nhật người dùng ${user.email}`,
    before,
    after: rest,
  });
  res.json(user);
});

// ───────── Đơn vị (Organizations) ─────────

organizationsRouter.get('/', async (req, res) => {
  const type = q(req, 'type');
  const items = await prisma.organization.findMany({
    where: { ...(type ? { type: type as OrganizationType } : {}) },
    orderBy: [{ type: 'asc' }, { name: 'asc' }],
  });
  res.json({ items });
});

const orgSchema = z.object({
  name: z.string().trim().min(1, 'Nhập tên đơn vị'),
  type: z.nativeEnum(OrganizationType),
  note: optionalString,
  active: z.boolean().optional(),
});

organizationsRouter.post('/', requireSystemAdmin, async (req, res) => {
  const data = orgSchema.parse(req.body);
  const org = await prisma.organization.create({ data });
  await logActivity(req, { action: 'CREATE', entityType: 'organization', entityId: org.id, summary: `Tạo đơn vị ${org.name}`, after: data });
  res.status(201).json(org);
});

organizationsRouter.put('/:id', requireSystemAdmin, async (req, res) => {
  const id = param(req, 'id');
  const data = orgSchema.partial().parse(req.body);
  const before = await prisma.organization.findUniqueOrThrow({ where: { id } });
  const org = await prisma.organization.update({ where: { id }, data });
  await logActivity(req, { action: 'UPDATE', entityType: 'organization', entityId: id, summary: `Cập nhật đơn vị ${org.name}`, before, after: data });
  res.json(org);
});
