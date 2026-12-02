import multer from 'multer';

/**
 * Chỉ nhận các trường chữ của form (multipart), từ chối mọi file: hệ thống không lưu hồ sơ, ảnh, biên bản —
 * người dùng tự lưu bên ngoài, web chỉ quản lý trạng thái và số liệu.
 */
export const formOnly = multer().none();
