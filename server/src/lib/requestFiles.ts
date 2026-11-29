import path from 'node:path';
import type { Request } from 'express';
import type { Prisma } from '@prisma/client';
import { badRequest } from './errors.js';
import { ALLOWED_EXT, ALLOWED_MIME, storage } from './storage.js';

/** Đọc dữ liệu JSON gửi kèm file (trường "payload" của multipart) hoặc body JSON thường. */
export function parsePayload(req: Request): unknown {
  if (typeof req.body?.payload !== 'string') return req.body;
  try {
    return JSON.parse(req.body.payload);
  } catch {
    throw badRequest('Dữ liệu gửi lên không phải JSON hợp lệ');
  }
}

export function checkFiles(files: Express.Multer.File[]) {
  for (const f of files) {
    if (!ALLOWED_EXT.has(path.extname(f.originalname).toLowerCase()) || !ALLOWED_MIME.has(f.mimetype)) throw badRequest(`Định dạng không được hỗ trợ: ${f.originalname}`);
  }
}

/**
 * Ghi file vào kho TRƯỚC khi mở transaction; trong transaction gọi save() để tạo bản ghi Attachment;
 * nếu transaction lỗi thì gọi cleanup() để không để lại file mồ côi.
 */
export async function stageFiles(files: Express.Multer.File[]) {
  checkFiles(files);
  const stored: { file: Express.Multer.File; key: string }[] = [];
  try {
    for (const file of files) stored.push({ file, key: await storage.put(file.buffer, file.originalname) });
  } catch (e) {
    await Promise.all(stored.map((s) => storage.remove(s.key).catch(() => undefined)));
    throw e;
  }
  return {
    count: stored.length,
    async save(tx: Prisma.TransactionClient, projectId: string, entityType: string, entityId: string, kind: string, userId: string) {
      const ids: string[] = [];
      for (const s of stored) {
        const a = await tx.attachment.create({
          data: { projectId, entityType, entityId, kind, fileName: s.file.originalname, mimeType: s.file.mimetype, size: s.file.size, storageKey: s.key, createdById: userId },
        });
        ids.push(a.id);
      }
      return ids;
    },
    async cleanup() {
      await Promise.all(stored.map((s) => storage.remove(s.key).catch(() => undefined)));
    },
  };
}
