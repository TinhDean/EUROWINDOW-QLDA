import multer from 'multer';
import { config } from '../config.js';

/** Upload vào bộ nhớ rồi chuyển sang lớp storage; giữ tên file UTF-8 (tiếng Việt). */
/**
 * Chỉ nhận các trường chữ của form (multipart), từ chối mọi file: hệ thống không lưu hồ sơ, ảnh, biên bản —
 * người dùng tự lưu bên ngoài, web chỉ quản lý trạng thái và số liệu.
 */
export const formOnly = multer().none();

export const memoryUpload = (maxBytes = config.maxUploadBytes) =>
  multer({ storage: multer.memoryStorage(), limits: { fileSize: maxBytes }, defParamCharset: 'utf8' } as multer.Options);
