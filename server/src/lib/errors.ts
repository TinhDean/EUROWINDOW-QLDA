import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';

/** Điều kiện còn thiếu khi một thao tác bị chặn — hiển thị kèm liên kết trên giao diện. */
export interface MissingCondition {
  code: string;
  message: string;
  link?: string;
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
    public missing?: MissingCondition[],
  ) {
    super(message);
  }
}

export const badRequest = (msg: string, details?: unknown) => new HttpError(400, msg, details);
export const forbidden = (msg = 'Bạn không có quyền thực hiện thao tác này') => new HttpError(403, msg);
export const notFound = (msg = 'Không tìm thấy dữ liệu') => new HttpError(404, msg);
export const conflict = (msg: string, details?: unknown) => new HttpError(409, msg, details);
export const blocked = (msg: string, missing: MissingCondition[]) => new HttpError(422, msg, undefined, missing);

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, details: err.details, missing: err.missing });
  }
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: 'Dữ liệu không hợp lệ',
      details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      return res.status(409).json({ error: 'Mã đã tồn tại, vui lòng dùng mã khác', details: err.meta });
    }
    if (err.code === 'P2025') return res.status(404).json({ error: 'Không tìm thấy dữ liệu' });
    if (err.code === 'P2003') return res.status(409).json({ error: 'Dữ liệu đang được sử dụng, không thể xoá' });
  }
  const e = err as { type?: string; code?: string };
  if (e?.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON không hợp lệ' });
  if (e?.code === 'LIMIT_UNEXPECTED_FILE') return res.status(400).json({ error: 'Hệ thống không nhận file đính kèm — hồ sơ, ảnh, biên bản lưu bên ngoài' });
  if (e?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'File vượt quá dung lượng cho phép' });
  console.error(err);
  return res.status(500).json({ error: 'Lỗi hệ thống, vui lòng thử lại' });
}
