import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../db.js';
import { authenticate, signToken } from '../middleware/auth.js';
import { HttpError, badRequest } from '../lib/errors.js';
import { logActivity } from '../lib/audit.js';

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Email không hợp lệ'),
  password: z.string().min(1, 'Nhập mật khẩu'),
});

authRouter.post('/login', async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    throw new HttpError(401, 'Email hoặc mật khẩu không đúng');
  }
  if (user.status !== 'ACTIVE') throw new HttpError(403, 'Tài khoản đã bị khoá');
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  req.user = user;
  await logActivity(req, { action: 'LOGIN', entityType: 'user', entityId: user.id, summary: 'Đăng nhập' });
  res.json({ token: signToken(user.id), user: { id: user.id, fullName: user.fullName, email: user.email, isAdmin: user.isAdmin } });
});

authRouter.get('/me', authenticate, async (req, res) => {
  const memberships = await prisma.projectMember.findMany({
    where: { userId: req.user!.id, active: true, project: { voidedAt: null } },
    select: { projectId: true, role: true, isLead: true },
  });
  res.json({ user: req.user, memberships });
});

const changePwSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, 'Mật khẩu mới tối thiểu 8 ký tự'),
});

authRouter.post('/change-password', authenticate, async (req, res) => {
  const { currentPassword, newPassword } = changePwSchema.parse(req.body);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) throw badRequest('Mật khẩu hiện tại không đúng');
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(newPassword, 10) } });
  await logActivity(req, { action: 'UPDATE', entityType: 'user', entityId: user.id, summary: 'Đổi mật khẩu' });
  res.json({ ok: true });
});
