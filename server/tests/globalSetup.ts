import { execSync } from 'node:child_process';

/**
 * Test chạy trên schema "test" riêng. Chỉ áp migration và seed (không xoá dữ liệu);
 * mỗi lần chạy, test tự tạo dự án mới với mã duy nhất nên không phụ thuộc dữ liệu cũ.
 */
export default function setup() {
  const url = 'postgresql://eurowindow:eurowindow@localhost:5433/eurowindow?schema=test';
  const env = { ...process.env, DATABASE_URL: url, SKIP_SAMPLE_WORKFLOW: '1' };
  execSync('npx prisma migrate deploy', { env, stdio: 'inherit' });
  execSync('npx tsx prisma/seed.ts', { env, stdio: 'inherit' });
}
