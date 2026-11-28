import type { Request } from 'express';
import { z } from 'zod';

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(50),
});

export function pagination(req: Request) {
  const { page, pageSize } = paginationSchema.parse(req.query);
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

export const optionalString = z
  .string()
  .trim()
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .optional();

export const optionalDate = z
  .union([z.string(), z.null()])
  .optional()
  .transform((v, ctx) => {
    if (v === undefined) return undefined;
    if (v === null || v === '') return null;
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Ngày không hợp lệ' });
      return z.NEVER;
    }
    return d;
  });

/** Lấy chuỗi tham số query (bỏ qua giá trị rỗng). */
export function q(req: Request, key: string): string | undefined {
  const v = req.query[key];
  if (typeof v !== 'string' || v.trim() === '') return undefined;
  return v.trim();
}

export function param(req: Request, key: string): string {
  return String(req.params[key]);
}
