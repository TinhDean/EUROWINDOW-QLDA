import { beforeAll, describe, expect, it } from 'vitest';
import type { DefectStatus } from '@prisma/client';
import { api, buildImportFile, setupProject } from './helpers.js';
import { defaultDueDate, isOverdue, missingForCreate, targetFor, type DefectAction } from '../src/lib/defectWorkflow.js';
import { notifyOverdueDefects } from '../src/routes/defects.js';
import { prisma } from '../src/db.js';

type Api = ReturnType<typeof api>;
let P: string;
let admin: Api, qaqc: Api, cht: Api, gs: Api, gdda: Api;
let sev: Record<string, string>;
let typeId: string;
let workItemCUA: string;
let gsUserId: string;
let positions: { id: string; code: string }[];
const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
const pdf = Buffer.from('%PDF-1.4\n%%EOF');
const today = new Date().toISOString().slice(0, 10);
const base = () => `/api/projects/${P}`;

function create(u: Api, payload: object, photos = 1) {
  let r = u.upload(`${base()}/defects`).field('payload', JSON.stringify(payload));
  for (let i = 0; i < photos; i++) r = r.attach('files', png, { filename: `loi-${i}.png`, contentType: 'image/png' });
  return r;
}
const act = (u: Api, id: string, payload: object, file?: 'png' | 'pdf') => {
  const x = u.upload(`${base()}/defects/${id}/transition`).field('payload', JSON.stringify(payload));
  return file ? x.attach('files', file === 'png' ? png : pdf, { filename: `f.${file}`, contentType: file === 'png' ? 'image/png' : 'application/pdf' }) : x;
};
const get = async (id: string) => (await qaqc.get(`${base()}/defects/${id}`)).body.defect;
async function assign(id: string) {
  expect((await qaqc.put(`${base()}/defects/${id}`, { responsibleText: 'Đội thi công 1', assigneeId: gsUserId, dueDate: today })).status).toBe(200);
}

beforeAll(async () => {
  const s = await setupProject('T5');
  ({ admin, qaqc, cht, gs, gdda } = s);
  P = s.projectId;
  sev = Object.fromEntries((await qaqc.get('/api/categories?type=DEFECT_SEVERITY')).body.items.map((c: { code: string; id: string }) => [c.code, c.id]));
  typeId = (await qaqc.get('/api/categories?type=DEFECT_TYPE')).body.items[0].id;
  workItemCUA = (await qaqc.get('/api/categories?type=WORK_ITEM')).body.items.find((c: { code: string }) => c.code === 'CUA').id;
  gsUserId = (await admin.get('/api/users?pageSize=100')).body.items.find((u: { email: string }) => u.email === 'gs@eurowindow.local').id;
  await admin.put(base(), { defectDueDays: { CRITICAL: 2, MAJOR: 5, MINOR: 10 } });
  const file = await buildImportFile([{ block: '1', floor: '2', area: 'B1', workItem: 'Cửa nhôm kính', product: 'D1', quantity: 5 }]);
  const pv = await qaqc.upload(`${base()}/imports/preview`).attach('file', file, 'vt.xlsx');
  await qaqc.post(`${base()}/imports/commit`, { attachmentId: pv.body.attachmentId });
  positions = (await qaqc.get(`${base()}/positions`)).body.items;
});

describe('Bảng chuyển trạng thái lỗi (hàm thuần)', () => {
  const ALL: DefectStatus[] = ['NEW', 'REPORTED', 'IN_PROGRESS', 'AWAITING_RECHECK', 'FIXED', 'CLOSED', 'VOIDED'];
  const ALLOWED: Record<string, DefectStatus> = {
    'NEW:REPORT': 'REPORTED',
    'REPORTED:START': 'IN_PROGRESS',
    'IN_PROGRESS:SUBMIT_FIX': 'AWAITING_RECHECK',
    'AWAITING_RECHECK:RECHECK:PASS': 'FIXED',
    'AWAITING_RECHECK:RECHECK:FAIL': 'IN_PROGRESS',
    'FIXED:CLOSE': 'CLOSED',
  };
  it('chỉ các chuyển đổi trong bảng 7.3 hợp lệ; "Đã khắc phục" chỉ qua kiểm tra lại Đạt', () => {
    for (const s of ALL) {
      for (const a of ['REPORT', 'START', 'SUBMIT_FIX', 'CLOSE'] as DefectAction[]) expect(targetFor(a, s), `${s}:${a}`).toBe(ALLOWED[`${s}:${a}`] ?? null);
      for (const r of ['PASS', 'FAIL'] as const) expect(targetFor('RECHECK', s, r), `${s}:RECHECK:${r}`).toBe(ALLOWED[`${s}:RECHECK:${r}`] ?? null);
      expect(targetFor('VOID', s)).toBe(['CLOSED', 'VOIDED'].includes(s) ? null : 'VOIDED');
    }
    const toFixed = ALL.flatMap((s) => (['REPORT', 'START', 'SUBMIT_FIX', 'CLOSE', 'VOID'] as DefectAction[]).map((a) => targetFor(a, s)));
    expect(toFixed).not.toContain('FIXED');
  });
  it('tạo lỗi cần vị trí, mô tả, mức độ, ít nhất một ảnh', () => {
    expect(missingForCreate({ positionId: null, description: '', severityId: null, photoCount: 0 }).map((m) => m.code)).toEqual(['position', 'description', 'severity', 'photo']);
  });
  it('hạn mặc định theo cấu hình dự án; chỉ quá hạn khi còn chờ xử lý', () => {
    const d = new Date('2026-01-01T08:00:00Z');
    expect(defaultDueDate({ defectDueDays: { MAJOR: 5 } }, 'MAJOR', d)?.toISOString()).toBe('2026-01-06T08:00:00.000Z');
    expect(defaultDueDate({ defectDueDays: null }, 'MAJOR', d)).toBeNull(); // không có số ngày mặc định của hệ thống
    const past = new Date(Date.now() - 86_400_000);
    expect(isOverdue({ status: 'IN_PROGRESS', dueDate: past })).toBe(true);
    expect(isOverdue({ status: 'FIXED', dueDate: past })).toBe(false);
  });
});

describe('Lỗi qua API', () => {
  it('ghi nhận: thiếu ảnh bị chặn; mức Nghiêm trọng tự chặn trình tư vấn; hạn mặc định theo mức độ', async () => {
    expect((await create(gs, { positionId: positions[0].id, severityId: sev.MAJOR, description: 'Thiếu vít' }, 0)).status).toBe(422);
    expect((await create(gdda, { positionId: positions[0].id, severityId: sev.MAJOR, description: 'x' })).status).toBe(403);
    const c = await create(gs, { positionId: positions[0].id, severityId: sev.CRITICAL, typeId, description: 'Khung không thẳng đứng', locationNote: 'Cạnh trái' });
    expect(c.status).toBe(201);
    expect(c.body).toMatchObject({ status: 'NEW', blocksSubmission: true, code: 'LO-0001' });
    expect(Math.round((new Date(c.body.dueDate).getTime() - new Date(c.body.detectedAt).getTime()) / 86_400_000)).toBe(2);
    // GS không được tự bật chặn cho mức khác Nghiêm trọng; QA/QC được
    expect((await create(gs, { positionId: positions[0].id, severityId: sev.MINOR, description: 'Trầy', blocksSubmission: true })).status).toBe(403);
    expect((await create(qaqc, { positionId: positions[0].id, severityId: sev.MINOR, description: 'Trầy', blocksSubmission: true })).body.blocksSubmission).toBe(true);
    // Không tắt được chặn của lỗi Nghiêm trọng
    expect((await qaqc.put(`${base()}/defects/${c.body.id}`, { blocksSubmission: false })).status).toBe(400);
  });

  it('đi hết vòng đời: giao việc → khắc phục → kiểm tra lại Không đạt → khắc phục lại → Đạt → đóng', async () => {
    const id = (await create(gs, { positionId: positions[1].id, severityId: sev.MAJOR, description: 'Lỗi bơm keo' })).body.id;
    // Báo cáo cần đơn vị, người xử lý, hạn — GS không được giao
    const r1 = await act(qaqc, id, { action: 'REPORT' });
    expect(r1.status).toBe(422);
    expect(r1.body.missing.map((m: { code: string }) => m.code)).toEqual(expect.arrayContaining(['responsible', 'assignee']));
    expect((await gs.put(`${base()}/defects/${id}`, { assigneeId: gsUserId })).status).toBe(403);
    await assign(id);
    expect((await act(cht, id, { action: 'REPORT' })).status).toBe(200); // CHT giao lỗi được
    expect((await act(gs, id, { action: 'START' })).status).toBe(200);
    // Báo đã khắc phục cần biện pháp + ảnh sau khắc phục
    expect((await act(gs, id, { action: 'SUBMIT_FIX', fixMeasure: 'Bơm lại keo' })).body.missing[0].code).toBe('afterFixPhoto');
    expect((await act(gs, id, { action: 'SUBMIT_FIX', fixMeasure: 'Bơm lại keo' }, 'png')).status).toBe(200);
    // GS / CHT không kiểm tra lại được
    expect((await act(gs, id, { action: 'RECHECK', recheckResult: 'PASS' })).status).toBe(403);
    expect((await act(cht, id, { action: 'RECHECK', recheckResult: 'PASS' })).status).toBe(403);
    expect((await act(qaqc, id, { action: 'RECHECK', recheckResult: 'FAIL' })).status).toBe(422); // thiếu nội dung chưa đạt
    expect((await act(qaqc, id, { action: 'RECHECK', recheckResult: 'FAIL', reason: 'Keo còn hở góc trên' })).status).toBe(200);
    let d = await get(id);
    expect(d).toMatchObject({ status: 'IN_PROGRESS', fixCount: 1, lastRecheckResult: 'FAIL' });
    await act(gs, id, { action: 'SUBMIT_FIX', fixMeasure: 'Bơm bổ sung góc trên' }, 'png');
    // Bấm "kiểm tra lại" hai lần cùng lúc: chỉ một lần được ghi
    const both = await Promise.all([act(qaqc, id, { action: 'RECHECK', recheckResult: 'PASS' }), act(qaqc, id, { action: 'RECHECK', recheckResult: 'PASS' })]);
    expect(both.map((x) => x.status).sort()).toEqual([200, expect.any(Number)]);
    expect(both.filter((x) => x.status === 200)).toHaveLength(1);
    d = await get(id);
    expect(d.status).toBe('FIXED');
    expect(d.rechecks.map((r: { result: string }) => r.result)).toEqual(['FAIL', 'PASS']);
    expect((await act(gs, id, { action: 'CLOSE' })).status).toBe(403);
    expect((await act(qaqc, id, { action: 'CLOSE' })).status).toBe(200);
    const hist = (await qaqc.get(`${base()}/defects/${id}`)).body.history.map((h: { toStatus: string }) => h.toStatus).reverse();
    expect(hist).toEqual(['NEW', 'REPORTED', 'IN_PROGRESS', 'AWAITING_RECHECK', 'IN_PROGRESS', 'AWAITING_RECHECK', 'FIXED', 'CLOSED']);
    // Đã đóng: không làm gì thêm
    expect((await act(qaqc, id, { action: 'VOID', reason: 'thử' })).status).toBe(422);
  });

  it('lỗi do tư vấn nêu: đóng cần biên bản xác nhận của tư vấn', async () => {
    const id = (await create(qaqc, { positionId: positions[2].id, source: 'SUPERVISOR', severityId: sev.MINOR, description: 'TVGS: vệ sinh khung' })).body.id;
    await assign(id);
    await act(qaqc, id, { action: 'REPORT' });
    await act(gs, id, { action: 'START' });
    await act(gs, id, { action: 'SUBMIT_FIX', fixMeasure: 'Vệ sinh' }, 'png');
    await act(qaqc, id, { action: 'RECHECK', recheckResult: 'PASS' });
    expect((await act(qaqc, id, { action: 'CLOSE' })).body.missing[0].code).toBe('supervisorDoc');
    expect((await act(qaqc, id, { action: 'CLOSE' }, 'pdf')).status).toBe(200);
  });

  it('huỷ lỗi ghi nhầm: Chỉ huy trưởng hoặc trưởng bộ phận hồ sơ, có lý do; GS không được', async () => {
    const id = (await create(gs, { positionId: positions[2].id, severityId: sev.MINOR, description: 'Ghi nhầm vị trí' })).body.id;
    expect((await act(gs, id, { action: 'VOID', reason: 'nhầm' })).status).toBe(403);
    expect((await act(cht, id, { action: 'VOID' })).status).toBe(422);
    expect((await act(cht, id, { action: 'VOID', reason: 'Ghi nhầm vị trí' })).status).toBe(200);
    expect(await prisma.defect.count({ where: { id } })).toBe(1); // không xoá cứng
  });

  it('tạo hàng loạt cho nhiều vị trí (ví dụ lô vật tư nghi vấn) — mỗi lỗi có ảnh riêng', async () => {
    const r = await create(qaqc, { positionIds: positions.slice(0, 3).map((p) => p.id), source: 'SUSPECT_LOT', severityId: sev.MAJOR, description: 'Kính lô GL-2611-07 nghi vấn bọt khí' });
    expect(r.status).toBe(201);
    expect(r.body.count).toBe(3);
    for (const d of r.body.items) expect(await prisma.attachment.count({ where: { entityType: 'defect', entityId: d.id, kind: 'DEFECT' } })).toBe(1);
  });

  it('quá hạn: hiện trong lọc và thống kê; thông báo cho người xử lý một lần', async () => {
    const id = (await create(qaqc, { positionId: positions[3].id, severityId: sev.MAJOR, description: 'Cửa cấn sàn', detectedAt: '2026-01-01', dueDate: '2026-01-05', assigneeId: gsUserId })).body.id;
    const list = await qaqc.get(`${base()}/defects?overdue=true`);
    expect(list.body.items.map((d: { id: string }) => d.id)).toContain(id);
    expect(list.body.items.find((d: { id: string }) => d.id === id).overdue).toBe(true);
    await notifyOverdueDefects();
    await notifyOverdueDefects();
    const n = await gs.get('/api/notifications');
    expect(n.body.items.filter((x: { type: string; entityId: string }) => x.type === 'OVERDUE' && x.entityId === id)).toHaveLength(1);
  });

  it('thống kê khớp danh sách lọc', async () => {
    const s = (await qaqc.get(`${base()}/stats`)).body.defects;
    const total = async (qs: string) => (await qaqc.get(`${base()}/defects?${qs}`)).body.total;
    expect(s.total).toBe(await total(''));
    expect(s.overdue).toBe(await total('overdue=true'));
    expect(s.byStatus.CLOSED).toBe(await total('status=CLOSED'));
    expect(s.criticalOpen).toBe(await total('severityCode=CRITICAL&open=true'));
    expect(s.trend).toHaveLength(8);
  });
});

describe('[Điều kiện hoàn thành] vị trí còn lỗi nghiêm trọng không chuyển được sang Đã trình tư vấn', () => {
  it('chặn trình tư vấn khi còn lỗi chặn chưa đóng; đóng xong thì trình được', async () => {
    const pos = positions[4];
    // Đưa vị trí tới Đạt nghiệm thu nội bộ + đã ký nội bộ (đã kiểm chứng đầy đủ ở kiểm thử giai đoạn 4)
    await prisma.productPosition.update({ where: { id: pos.id }, data: { siteStatus: 'QUALIFIED', constructionStatus: 'INSTALLED', qualityStatus: 'INTERNAL_PASSED', signStatus: 'SIGNED_INTERNAL' } });
    const critical = (await create(qaqc, { positionId: pos.id, severityId: sev.CRITICAL, description: 'Kính nứt góc' })).body.id;
    const S = (await qaqc.post(`${base()}/installation-inspections`, { stage: 'SUPERVISOR', workItemId: workItemCUA, positionIds: [pos.id] })).body.id;
    const r = await qaqc.post(`${base()}/installation-inspections/${S}/submit`, { submittedAt: today });
    expect(r.status).toBe(422);
    expect(r.body.missing.map((m: { code: string }) => m.code)).toContain('blockingDefect:LO-0001'.replace('LO-0001', (await get(critical)).code));
    expect((await qaqc.get(`${base()}/positions/${pos.id}`)).body.position.qualityStatus).toBe('INTERNAL_PASSED');
    // Khắc phục và kiểm tra lại đạt nhưng CHƯA ĐÓNG → vẫn chặn
    await assign(critical);
    await act(qaqc, critical, { action: 'REPORT' });
    await act(gs, critical, { action: 'START' });
    await act(gs, critical, { action: 'SUBMIT_FIX', fixMeasure: 'Thay kính' }, 'png');
    await act(qaqc, critical, { action: 'RECHECK', recheckResult: 'PASS' });
    expect((await qaqc.post(`${base()}/installation-inspections/${S}/submit`, { submittedAt: today })).status).toBe(422);
    await act(qaqc, critical, { action: 'CLOSE' });
    expect((await qaqc.post(`${base()}/installation-inspections/${S}/submit`, { submittedAt: today })).status).toBe(200);
    expect((await qaqc.get(`${base()}/positions/${pos.id}`)).body.position.qualityStatus).toBe('SUBMITTED_TO_SUPERVISOR');
  });
});
