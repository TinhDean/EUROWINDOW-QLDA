import { Router } from 'express';
import { prisma } from '../db.js';
import { param } from '../lib/http.js';

export const notificationsRouter = Router();

/** Thông báo của chính người dùng, chỉ ở các dự án còn được gán. */
notificationsRouter.get('/', async (req, res) => {
  const userId = req.user!.id;
  const [items, unread] = await Promise.all([
    prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 50, include: { project: { select: { code: true } } } }),
    prisma.notification.count({ where: { userId, readAt: null } }),
  ]);
  res.json({ items, unread });
});

notificationsRouter.post('/read-all', async (req, res) => {
  await prisma.notification.updateMany({ where: { userId: req.user!.id, readAt: null }, data: { readAt: new Date() } });
  res.json({ ok: true });
});

notificationsRouter.post('/:id/read', async (req, res) => {
  await prisma.notification.updateMany({ where: { id: param(req, 'id'), userId: req.user!.id }, data: { readAt: new Date() } });
  res.json({ ok: true });
});
