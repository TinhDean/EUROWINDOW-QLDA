import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import type { Prisma } from '@prisma/client';
import { config } from './config.js';
import { prisma } from './db.js';
import { authenticate, requireSystemAdmin } from './middleware/auth.js';
import { errorHandler } from './lib/errors.js';
import { pagination, q } from './lib/http.js';
import { authRouter } from './routes/auth.js';
import { organizationsRouter, usersRouter } from './routes/users.js';
import { projectScopedRouter, projectsRouter } from './routes/projects.js';
import { structureRouter } from './routes/structure.js';
import { positionsRouter } from './routes/positions.js';
import { importsRouter } from './routes/imports.js';
import { attachmentsRouter } from './routes/attachments.js';
import { categoriesRouter } from './routes/categories.js';
import { documentsRouter } from './routes/documents.js';
import { notificationsRouter } from './routes/notifications.js';
import { materialsRouter } from './routes/materials.js';
import { installationsRouter } from './routes/installations.js';
import { defectsRouter } from './routes/defects.js';

// Các phân hệ theo dự án: /api/projects/:projectId/... (gắn một lần khi nạp module)
projectScopedRouter.use(structureRouter);
projectScopedRouter.use(positionsRouter);
projectScopedRouter.use(importsRouter);
projectScopedRouter.use(attachmentsRouter);
projectScopedRouter.use(documentsRouter);
projectScopedRouter.use(materialsRouter);
projectScopedRouter.use(installationsRouter);
projectScopedRouter.use(defectsRouter);

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use(cors({ origin: config.corsOrigin, exposedHeaders: ['Content-Disposition'] }));
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.use('/api/auth', authRouter);

  const api = express.Router();
  api.use(authenticate);
  api.use('/users', usersRouter);
  api.use('/organizations', organizationsRouter);
  api.use('/categories', categoriesRouter);
  api.use('/projects', projectsRouter);
  api.use('/notifications', notificationsRouter);

  // Nhật ký toàn hệ thống (Admin)
  api.get('/activity', requireSystemAdmin, async (req, res) => {
    const { skip, take, page, pageSize } = pagination(req);
    const search = q(req, 'search');
    const where: Prisma.ActivityLogWhereInput = search
      ? { OR: [{ summary: { contains: search, mode: 'insensitive' } }, { userName: { contains: search, mode: 'insensitive' } }] }
      : {};
    const [items, total] = await Promise.all([
      prisma.activityLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take, include: { project: { select: { code: true } } } }),
      prisma.activityLog.count({ where }),
    ]);
    res.json({ items, total, page, pageSize });
  });

  app.use('/api', api);
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API không tồn tại' });
  });
  app.use(errorHandler);
  return app;
}
