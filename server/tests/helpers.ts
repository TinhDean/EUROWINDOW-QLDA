import request from 'supertest';
import ExcelJS from 'exceljs';
import { createApp } from '../src/app.js';

export const app = createApp();

export async function login(email: string, password = 'Demo@1234') {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`login failed ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.token as string;
}

export const adminLogin = () => login('admin@eurowindow.local', 'Admin@123');

export function api(token: string) {
  const auth = (r: request.Test) => r.set('Authorization', `Bearer ${token}`);
  return {
    get: (url: string) => auth(request(app).get(url)),
    post: (url: string, body?: object) => auth(request(app).post(url)).send(body ?? {}),
    put: (url: string, body?: object) => auth(request(app).put(url)).send(body ?? {}),
    del: (url: string) => auth(request(app).delete(url)),
    upload: (url: string) => auth(request(app).post(url)),
  };
}

/** Tạo dự án mới (mã duy nhất mỗi lần chạy) và gán bốn vai trò mẫu. */
export async function setupProject(prefix: string) {
  const admin = api(await adminLogin());
  const run = Date.now().toString(36).toUpperCase();
  const p = await admin.post('/api/projects', { code: `${prefix}-${run}`, name: `Dự án test ${prefix}` });
  if (p.status !== 201) throw new Error(JSON.stringify(p.body));
  const users = await admin.get('/api/users?pageSize=100');
  const roles: Record<string, string> = {
    'gdda@eurowindow.local': 'PROJECT_DIRECTOR',
    'cht@eurowindow.local': 'SITE_COMMANDER',
    'qaqc@eurowindow.local': 'DOCUMENT_CONTROL',
    'gs@eurowindow.local': 'SITE_SUPERVISOR',
  };
  for (const u of users.body.items as { id: string; email: string }[]) {
    if (roles[u.email]) await admin.post(`/api/projects/${p.body.id}/members`, { userId: u.id, role: roles[u.email], isLead: u.email.startsWith('qaqc') });
  }
  return {
    projectId: p.body.id as string,
    admin,
    gdda: api(await login('gdda@eurowindow.local')),
    cht: api(await login('cht@eurowindow.local')),
    qaqc: api(await login('qaqc@eurowindow.local')),
    gs: api(await login('gs@eurowindow.local')),
  };
}

/** Tạo file Excel nhập vị trí từ các dòng dữ liệu. */
export async function buildImportFile(rows: Record<string, string | number>[]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Vi tri');
  const headers = ['Block *', 'Tầng *', 'Khu vực *', 'Trục', 'Hạng mục *', 'Mã sản phẩm *', 'Số lượng', 'STT', 'Kích thước thiết kế', 'Bản vẽ tham chiếu', 'Ghi chú', 'Mã vị trí (tuỳ chọn)'];
  const keys = ['block', 'floor', 'area', 'axis', 'workItem', 'product', 'quantity', 'seq', 'designSize', 'drawingRef', 'note', 'code'];
  ws.addRow(headers);
  for (const r of rows) ws.addRow(keys.map((k) => r[k] ?? ''));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
