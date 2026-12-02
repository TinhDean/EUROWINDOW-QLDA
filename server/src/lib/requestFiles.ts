import type { Request } from 'express';
import { badRequest } from './errors.js';

/** Đọc dữ liệu JSON gửi dạng form (trường "payload" của multipart) hoặc body JSON thường. */
export function parsePayload(req: Request): unknown {
  if (typeof req.body?.payload !== 'string') return req.body;
  try {
    return JSON.parse(req.body.payload);
  } catch {
    throw badRequest('Dữ liệu gửi lên không phải JSON hợp lệ');
  }
}
