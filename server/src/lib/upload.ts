import multer from 'multer';
import { config } from '../config.js';

/** Upload vào bộ nhớ rồi chuyển sang lớp storage; giữ tên file UTF-8 (tiếng Việt). */
export const memoryUpload = (maxBytes = config.maxUploadBytes) =>
  multer({ storage: multer.memoryStorage(), limits: { fileSize: maxBytes }, defParamCharset: 'utf8' } as multer.Options);
