import { beforeAll, describe, expect, it } from 'vitest';
import { adminLogin, api, importRows, login } from './helpers.js';
import { buildPositionCode, normalizeFloorCode } from '../src/lib/positionCode.js';
import { can, DEFAULT_MATRIX } from '../src/lib/permissions.js';
import { prisma } from '../src/db.js';

let admin: ReturnType<typeof api>;
let qaqc: ReturnType<typeof api>;
let gs: ReturnType<typeof api>;
let gdda: ReturnType<typeof api>;
let demoId: string;
let otherId: string;

beforeAll(async () => {
  admin = api(await adminLogin());
  qaqc = api(await login('qaqc@eurowindow.local'));
  gs = api(await login('gs@eurowindow.local'));
  gdda = api(await login('gdda@eurowindow.local'));
  // Mỗi lần chạy tạo hai dự án mới: A (gán bốn vai trò) và B (không gán ai)
  const run = Date.now().toString(36).toUpperCase();
  const a = await admin.post('/api/projects', { code: `T1A-${run}`, name: 'Dự án test A' });
  expect(a.status).toBe(201);
  demoId = a.body.id;
  const users = await admin.get('/api/users?pageSize=100');
  const roles: Record<string, string> = {
    'gdda@eurowindow.local': 'PROJECT_DIRECTOR',
    'cht@eurowindow.local': 'SITE_COMMANDER',
    'qaqc@eurowindow.local': 'DOCUMENT_CONTROL',
    'gs@eurowindow.local': 'SITE_SUPERVISOR',
  };
  for (const u of users.body.items as { id: string; email: string }[]) {
    if (roles[u.email]) {
      const m = await admin.post(`/api/projects/${demoId}/members`, { userId: u.id, role: roles[u.email], isLead: u.email.startsWith('qaqc') });
      expect(m.status).toBe(201);
    }
  }
  const other = await admin.post('/api/projects', { code: `T1B-${run}`, name: 'Dự án test B' });
  expect(other.status).toBe(201);
  otherId = other.body.id;
});

describe('Quy tắc mã vị trí', () => {
  it('sinh mã theo quy tắc mặc định', () => {
    expect(buildPositionCode('{block}-{floor}-{area}-{product}-{seq:2}', { block: 'A', floor: 'T05', area: 'A-B', product: 'D1', seq: 1 })).toBe('A-T05-AB-D1-01');
    expect(buildPositionCode('BL{block}-{floor}-{area}-{product}-{seq:2}', { block: '1', floor: 'T05', area: 'B1', product: 'D1', seq: 1 })).toBe('BL1-T05-B1-D1-01');
  });
  it('chuẩn hoá mã tầng', () => {
    expect(normalizeFloorCode('5')).toBe('T05');
    expect(normalizeFloorCode('t12')).toBe('T12');
    expect(normalizeFloorCode('Mái')).toBe('MÁI');
  });
});

describe('Ma trận quyền', () => {
  it('Giám sát hiện trường không được kết luận Đạt, không đóng lỗi', () => {
    const m = { role: 'SITE_SUPERVISOR' as const, isLead: false, permissionOverrides: null };
    expect(can(m, false, 'u', 'INSPECTION_CONCLUDE')).toBe(false);
    expect(can(m, false, 'u', 'DEFECT_RECHECK_CLOSE')).toBe(false);
    expect(can(m, false, 'u', 'CHECKLIST_FILL')).toBe(true);
  });
  it('Bộ phận hồ sơ chỉ cấu hình danh mục khi là trưởng bộ phận', () => {
    expect(DEFAULT_MATRIX.DOCUMENT_CONTROL.CONFIG_CATALOG).toBe('lead');
    expect(can({ role: 'DOCUMENT_CONTROL', isLead: false, permissionOverrides: null }, false, 'u', 'CONFIG_CATALOG')).toBe(false);
    expect(can({ role: 'DOCUMENT_CONTROL', isLead: true, permissionOverrides: null }, false, 'u', 'CONFIG_CATALOG')).toBe(true);
  });
  it('xoá dữ liệu chưa ký: chỉ dữ liệu do mình tạo', () => {
    const m = { role: 'SITE_SUPERVISOR' as const, isLead: false, permissionOverrides: null };
    expect(can(m, false, 'u1', 'DELETE_UNSIGNED', 'u1')).toBe(true);
    expect(can(m, false, 'u1', 'DELETE_UNSIGNED', 'u2')).toBe(false);
  });
  it('Admin điều chỉnh được quyền theo thành viên', () => {
    expect(can({ role: 'SITE_SUPERVISOR', isLead: false, permissionOverrides: { DEFECT_RECHECK_CLOSE: true } }, false, 'u', 'DEFECT_RECHECK_CLOSE')).toBe(true);
  });
});

describe('Phân quyền theo dự án', () => {
  it('người dự án A không thấy dự án B', async () => {
    const list = await qaqc.get('/api/projects');
    expect(list.status).toBe(200);
    const codes = list.body.items.map((p: { code: string }) => p.code);
    const ids = list.body.items.map((p: { id: string }) => p.id);
    expect(codes).toContain('A');
    expect(ids).toContain(demoId);
    expect(ids).not.toContain(otherId);
    expect((await qaqc.get(`/api/projects/${otherId}`)).status).toBe(404);
    expect((await qaqc.get(`/api/projects/${otherId}/positions`)).status).toBe(404);
    expect((await qaqc.get(`/api/projects/${otherId}/tree`)).status).toBe(404);
  });
  it('API yêu cầu đăng nhập', async () => {
    const res = await api('invalid').get('/api/projects');
    expect(res.status).toBe(401);
  });
  it('chỉ Admin quản lý người dùng', async () => {
    expect((await qaqc.get('/api/users')).status).toBe(403);
    expect((await admin.get('/api/users')).status).toBe(200);
  });
  it('Giám đốc dự án không được tạo cấu trúc', async () => {
    const res = await gdda.post(`/api/projects/${demoId}/blocks`, { code: 'Z', name: 'Block Z' });
    expect(res.status).toBe(403);
  });
});

describe('Nhập danh sách vị trí trực tiếp trên web', () => {
  let importId: string;
  const preview = (rows: object[]) => qaqc.post(`/api/projects/${demoId}/imports/preview`, { rows });
  const validCodes = (body: { items: { status: string; code: string }[] }) => body.items.filter((i) => i.status === 'VALID').map((i) => i.code);
  const rows1 = [
    { block: '1', floor: '5', area: 'B1', axis: 'A-B', workItem: 'Cửa nhôm kính', product: 'D1', quantity: 3, designSize: '900x2200' },
    { block: '1', floor: 'T05', area: 'B1', axis: 'A-B', workItem: 'cua nhom kinh', product: 'W3', quantity: 1 },
    { block: '1', floor: 'T06', area: 'A2', workItem: 'Lan can kính', product: 'LC2', seq: 7 },
    { block: '1', floor: 'T06', area: 'A2', workItem: 'Hạng mục lạ', product: 'X1' },
    { block: '', floor: 'T06', area: 'BC', workItem: 'Vách kính', product: 'V1' },
    { block: '1', floor: 'T06', area: 'A2', workItem: 'Lan can kính', product: 'LC2', seq: 7 },
  ];

  it('xem trước: phân loại dòng hợp lệ, lỗi, trùng mã — chưa ghi gì vào CSDL', async () => {
    const before = await prisma.productPosition.count({ where: { projectId: demoId } });
    const res = await preview(rows1);
    expect(res.status).toBe(200);
    expect(res.body.summary).toMatchObject({ valid: 5, error: 2, duplicate: 1, newBlocks: ['1'] });
    expect(validCodes(res.body)).toEqual(['BL1-T05-B1-D1-01', 'BL1-T05-B1-D1-02', 'BL1-T05-B1-D1-03', 'BL1-T05-B1-W3-01', 'BL1-T06-A2-LC2-07']);
    // Lỗi báo đúng số dòng trên bảng nhập
    expect(res.body.items.filter((i: { status: string }) => i.status === 'ERROR').map((i: { rowNumber: number }) => i.rowNumber)).toEqual([4, 5]);
    expect(await prisma.productPosition.count({ where: { projectId: demoId } })).toBe(before);
  });

  it('một dòng nhiều tầng / nhiều khu vực: "1-3" và "B1,B2" trải thành 6 vị trí', async () => {
    const res = await preview([{ block: '9', floor: '1-3', area: 'B1, B2', workItem: 'Vách kính', product: 'V9' }]);
    expect(validCodes(res.body)).toEqual(['BL9-T01-B1-V9-01', 'BL9-T01-B2-V9-01', 'BL9-T02-B1-V9-01', 'BL9-T02-B2-V9-01', 'BL9-T03-B1-V9-01', 'BL9-T03-B2-V9-01']);
    expect(res.body.totalRows).toBe(1);
    expect((await preview([{ block: '9', floor: '1-500', area: 'B1', workItem: 'Vách kính', product: 'V9' }])).status).toBe(400);
  });

  it('xác nhận: tạo Block/tầng/khu vực còn thiếu và các vị trí; bấm xác nhận lần 2 bị chặn', async () => {
    const codes = validCodes((await preview(rows1)).body);
    const res = await qaqc.post(`/api/projects/${demoId}/imports/commit`, { rows: rows1, codes });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ createdRows: 5, fileName: 'Nhập trên web — 6 dòng' });
    importId = res.body.id;
    const tree = await qaqc.get(`/api/projects/${demoId}/tree`);
    const blockA = tree.body.tree.find((b: { code: string }) => b.code === '1');
    expect(blockA.positionCount).toBe(5);
    expect(blockA.floors.map((f: { code: string }) => f.code).sort()).toEqual(['T05', 'T06']);
    // Bấm xác nhận lần nữa với cùng bản xem trước: mã đã khác (đã tồn tại) → 409, không tạo trùng
    expect((await qaqc.post(`/api/projects/${demoId}/imports/commit`, { rows: rows1, codes })).status).toBe(409);
    expect(await prisma.productPosition.count({ where: { importId } })).toBe(5);
  });

  it('nhập lần 2 phát hiện trùng mã với dữ liệu đã có và đánh số tiếp', async () => {
    const res = await preview([{ block: '1', floor: 'T05', area: 'B1', workItem: 'Cửa nhôm kính', product: 'D1', quantity: 1 }, { block: '1', floor: 'T05', area: 'B1', workItem: 'Cửa nhôm kính', product: 'D1', code: 'BL1-T05-B1-D1-01' }]);
    expect(res.status).toBe(200);
    expect(res.body.items[0].code).toBe('BL1-T05-B1-D1-04');
    expect(res.body.items[1].status).toBe('DUPLICATE');
  });

  it('mã sản phẩm đã thuộc hạng mục khác bị báo lỗi', async () => {
    const res = await preview([{ block: '1', floor: 'T05', area: 'B1', workItem: 'Vách kính', product: 'D1' }]);
    expect(res.body.items[0].status).toBe('ERROR');
  });

  it('không nhận file Excel tải lên nữa; Giám sát hiện trường không được nhập', async () => {
    const r = await qaqc.upload(`/api/projects/${demoId}/imports/preview`).attach('file', Buffer.from('PK'), 'vt.xlsx');
    expect(r.status).toBe(400);
    expect((await gs.post(`/api/projects/${demoId}/imports/preview`, { rows: rows1 })).status).toBe(403);
  });

  it('lịch sử nhập ghi người nhập và số dòng; nhật ký có bản ghi IMPORT', async () => {
    const list = await qaqc.get(`/api/projects/${demoId}/imports`);
    expect(list.body.items[0].createdByName).toBe('Lê Thị Hồ Sơ');
    const log = await qaqc.get(`/api/projects/${demoId}/activity?action=IMPORT`);
    expect(log.body.total).toBeGreaterThanOrEqual(1);
    expect(log.body.items[0].role).toBe('DOCUMENT_CONTROL');
  });

  it('không hoàn tác được khi vị trí đã có dữ liệu; hoàn tác được khi chưa có', async () => {
    const positions = await qaqc.get(`/api/projects/${demoId}/positions?importId=${importId}`);
    const pos = positions.body.items[0];
    const st = await gs.post(`/api/projects/${demoId}/positions/${pos.id}/status`, { field: 'siteStatus', to: 'READY' });
    expect(st.status).toBe(200);
    expect(st.body.constructionStatus).toBe('SITE_READY');
    expect((await qaqc.post(`/api/projects/${demoId}/imports/${importId}/undo`)).status).toBe(409);

    // Lần nhập mới, chưa có dữ liệu → hoàn tác được
    const cm = await importRows(qaqc, demoId, [{ block: '2', floor: 'T01', area: 'B3', workItem: 'Vách kính', product: 'V1', quantity: 2 }]);
    const undo = await qaqc.post(`/api/projects/${demoId}/imports/${cm.id}/undo`);
    expect(undo.status).toBe(200);
    expect(undo.body.removed).toBe(2);
    expect((await qaqc.get(`/api/projects/${demoId}/positions?importId=${cm.id}`)).body.total).toBe(0);
  });
});

describe('Trạng thái vị trí và lịch sử', () => {
  it('không cho Đang thi công khi mặt bằng chưa Đạt điều kiện; ghi lịch sử từng bước', async () => {
    const positions = await gs.get(`/api/projects/${demoId}/positions?search=W3`);
    const pos = positions.body.items[0];
    const bad = await gs.post(`/api/projects/${demoId}/positions/${pos.id}/status`, { field: 'constructionStatus', to: 'IN_PROGRESS' });
    expect(bad.status).toBe(400);
    await gs.post(`/api/projects/${demoId}/positions/${pos.id}/status`, { field: 'siteStatus', to: 'QUALIFIED' });
    const ok = await gs.post(`/api/projects/${demoId}/positions/${pos.id}/status`, { field: 'constructionStatus', to: 'IN_PROGRESS' });
    expect(ok.status).toBe(200);
    const detail = await gs.get(`/api/projects/${demoId}/positions/${pos.id}`);
    expect(detail.body.history.length).toBe(3);
    expect(detail.body.history[0]).toMatchObject({ field: 'constructionStatus', fromStatus: 'QUALIFIED', toStatus: 'IN_PROGRESS', role: 'SITE_SUPERVISOR' });
  });
  it('Giám đốc dự án không cập nhật được trạng thái thi công', async () => {
    const positions = await gdda.get(`/api/projects/${demoId}/positions`);
    const res = await gdda.post(`/api/projects/${demoId}/positions/${positions.body.items[0].id}/status`, { field: 'siteStatus', to: 'OBSTRUCTED' });
    expect(res.status).toBe(403);
  });
});

describe('Danh mục', () => {
  it('mục đã được dùng không xoá được, chỉ ngừng sử dụng', async () => {
    const cats = await admin.get('/api/categories?type=WORK_ITEM');
    const cua = cats.body.items.find((c: { code: string }) => c.code === 'CUA');
    expect((await admin.del(`/api/categories/${cua.id}`)).status).toBe(409);
    const off = await admin.put(`/api/categories/${cua.id}`, { active: false });
    expect(off.body.active).toBe(false);
    await admin.put(`/api/categories/${cua.id}`, { active: true });
  });
  it('mục chưa dùng xoá được', async () => {
    const c = await admin.post('/api/categories', { type: 'UNIT', code: 'TMP', name: 'tạm' });
    expect(c.status).toBe(201);
    expect((await admin.del(`/api/categories/${c.body.id}`)).status).toBe(200);
  });
  it('Giám sát hiện trường không cấu hình được danh mục', async () => {
    expect((await gs.post('/api/categories', { type: 'UNIT', code: 'X', name: 'x' })).status).toBe(403);
  });
});

describe('File đính kèm đã gỡ — hồ sơ, ảnh lưu bên ngoài hệ thống', () => {
  it('không còn API tải lên / tải về file', async () => {
    const png = Buffer.from('89504e470d0a1a0a', 'hex');
    const up = await gs.upload(`/api/projects/${demoId}/attachments`).field('entityType', 'project').field('entityId', demoId).attach('files', png, { filename: 'a.png', contentType: 'image/png' });
    expect(up.status).toBe(404);
    expect((await gs.get(`/api/projects/${demoId}/attachments`)).status).toBe(404);
  });
});
