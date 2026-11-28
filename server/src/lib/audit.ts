import type { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { prisma } from '../db.js';

type Tx = Prisma.TransactionClient | typeof prisma;

export interface LogInput {
  projectId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  summary?: string;
  before?: unknown;
  after?: unknown;
}

const toJson = (v: unknown) => (v === undefined ? undefined : (JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue));

/** Ghi nhật ký thao tác (chỉ ghi thêm). */
export async function logActivity(req: Request, input: LogInput, tx: Tx = prisma) {
  await tx.activityLog.create({
    data: {
      userId: req.user?.id,
      userName: req.user?.fullName,
      role: req.ctx?.roleLabel ?? (req.user?.isAdmin ? 'SYSTEM_ADMIN' : undefined),
      projectId: input.projectId ?? req.ctx?.project.id ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      summary: input.summary,
      before: toJson(input.before),
      after: toJson(input.after),
      ip: req.ip,
    },
  });
}

export interface StatusChange {
  projectId: string;
  entityType: string;
  entityId: string;
  field: string;
  from?: string | null;
  to: string;
  note?: string | null;
  attachmentId?: string | null;
  isCorrection?: boolean;
}

/** Ghi lịch sử chuyển trạng thái (ApprovalHistory): ai, lúc nào, vai trò gì, từ đâu sang đâu. */
export async function recordStatusChange(req: Request, c: StatusChange, tx: Tx = prisma) {
  await tx.approvalHistory.create({
    data: {
      projectId: c.projectId,
      entityType: c.entityType,
      entityId: c.entityId,
      field: c.field,
      fromStatus: c.from ?? null,
      toStatus: c.to,
      userId: req.user?.id,
      userName: req.user?.fullName,
      role: req.ctx?.roleLabel,
      note: c.note ?? null,
      attachmentId: c.attachmentId ?? null,
      isCorrection: c.isCorrection ?? false,
    },
  });
}
