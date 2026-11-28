import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { Project, ProjectMember, User } from '@prisma/client';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { HttpError, forbidden, notFound } from '../lib/errors.js';
import { can, type Action } from '../lib/permissions.js';

export type AuthUser = Pick<User, 'id' | 'fullName' | 'email' | 'isAdmin' | 'status'>;

export interface ProjectCtx {
  project: Project;
  member: ProjectMember | null;
  /** Vai trò hiển thị trong nhật ký */
  roleLabel: string;
  can: (action: Action, ownerId?: string | null) => boolean;
  require: (action: Action, ownerId?: string | null) => void;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
      ctx?: ProjectCtx;
    }
  }
}

export function signToken(userId: string): string {
  return jwt.sign({ sub: userId }, config.jwtSecret, { expiresIn: config.jwtExpiresIn } as jwt.SignOptions);
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
  if (!token) throw new HttpError(401, 'Vui lòng đăng nhập');
  let payload: jwt.JwtPayload;
  try {
    payload = jwt.verify(token, config.jwtSecret) as jwt.JwtPayload;
  } catch {
    throw new HttpError(401, 'Phiên đăng nhập đã hết hạn');
  }
  const user = await prisma.user.findUnique({
    where: { id: String(payload.sub) },
    select: { id: true, fullName: true, email: true, isAdmin: true, status: true },
  });
  if (!user || user.status !== 'ACTIVE') throw new HttpError(401, 'Tài khoản không hợp lệ hoặc đã bị khoá');
  req.user = user;
  next();
}

export function requireSystemAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.user?.isAdmin) throw forbidden();
  next();
}

/** Nạp dự án + vai trò của người dùng. Người không được gán dự án sẽ không thấy dự án (404). */
export async function loadProjectCtx(user: AuthUser, projectId: string): Promise<ProjectCtx> {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw notFound('Không tìm thấy dự án');
  // Dự án đã huỷ: ẩn với mọi người, chỉ Admin hệ thống còn truy cập để tra cứu / khôi phục
  if (project.voidedAt && !user.isAdmin) throw notFound('Không tìm thấy dự án');
  const member = await prisma.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId: user.id } },
  });
  const activeMember = member && member.active ? member : null;
  if (!user.isAdmin && !activeMember) throw notFound('Không tìm thấy dự án');
  const roleLabel = activeMember ? activeMember.role : 'SYSTEM_ADMIN';
  const check = (action: Action, ownerId?: string | null) => can(activeMember, user.isAdmin, user.id, action, ownerId);
  return {
    project,
    member: activeMember,
    roleLabel: user.isAdmin && !activeMember ? 'SYSTEM_ADMIN' : roleLabel,
    can: check,
    require: (action, ownerId) => {
      if (!check(action, ownerId)) throw forbidden();
    },
  };
}

export async function projectContext(req: Request, _res: Response, next: NextFunction) {
  const projectId = req.params.projectId as string;
  req.ctx = await loadProjectCtx(req.user!, projectId);
  next();
}

export function requirePerm(action: Action) {
  return (req: Request, _res: Response, next: NextFunction) => {
    req.ctx!.require(action);
    next();
  };
}
