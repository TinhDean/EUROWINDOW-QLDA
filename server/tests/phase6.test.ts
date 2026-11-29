import { beforeAll, describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import type { ConstructionStatus, PositionSignStatus, QualityStatus, SiteStatus } from '@prisma/client';
import { api, importRows, setupProject } from './helpers.js';
import { PROGRESS_KEYS, PROGRESS_WHERE, progressOf } from '../src/lib/progress.js';
import { HEADER_ROW, toneOf } from '../src/lib/excel.js';
import { prisma } from '../src/db.js';

type Api = ReturnType<typeof api>;
let P: string;
let qaqc: Api, gs: Api;
let blocks: { id: string; code: string; floors: { id: string; code: string }[] }[];
const base = () => `/api/projects/${P}`;
const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');

/** Mọi tổ hợp trạng thái hợp lệ để phủ hết các nhóm tiến độ. */
const COMBOS: { site: SiteStatus; construction: ConstructionStatus; quality: QualityStatus; sign: PositionSignStatus }[] = [
  { site: 'NOT_READY', construction: 'NO_SITE', quality: 'NOT_INSPECTED', sign: 'NOT_CREATED' },
  { site: 'OBSTRUCTED', construction: 'OBSTRUCTED', quality: 'NOT_INSPECTED', sign: 'NOT_CREATED' },
  { site: 'PENDING', construction: 'SITE_READY', quality: 'NOT_INSPECTED', sign: 'NOT_CREATED' },
  { site: 'READY', construction: 'SITE_READY', quality: 'NOT_INSPECTED', sign: 'NOT_CREATED' },
  { site: 'QUALIFIED', construction: 'IN_PROGRESS', quality: 'NOT_INSPECTED', sign: 'NOT_CREATED' },
  { site: 'QUALIFIED', construction: 'INSTALLED', quality: 'NOT_INSPECTED', sign: 'NOT_CREATED' },
  { site: 'QUALIFIED', construction: 'INSTALLED', quality: 'AWAITING_INTERNAL', sign: 'NOT_CREATED' },
  { site: 'QUALIFIED', construction: 'INSTALLED', quality: 'FAILED_NEEDS_FIX', sign: 'NOT_CREATED' },
  { site: 'QUALIFIED', construction: 'INSTALLED', quality: 'FIXED_AWAITING_RECHECK', sign: 'NOT_CREATED' },
  { site: 'QUALIFIED', construction: 'INSTALLED', quality: 'INTERNAL_PASSED', sign: 'CREATED_UNSIGNED' },
  { site: 'QUALIFIED', construction: 'INSTALLED', quality: 'SUBMITTED_TO_SUPERVISOR', sign: 'SIGNED_INTERNAL' },
  { site: 'QUALIFIED', construction: 'INSTALLED', quality: 'SUPERVISOR_REQUESTED_FIX', sign: 'SIGNED_INTERNAL' },
  { site: 'QUALIFIED', construction: 'INSTALLED', quality: 'SUPERVISOR_PASSED', sign: 'SIGNED_INTERNAL' },
  { site: 'QUALIFIED', construction: 'INSTALLED', quality: 'SUPERVISOR_PASSED', sign: 'SIGNED_ALL' },
];

async function readXlsx(buf: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  return { ws, dataRows: ws.rowCount - HEADER_ROW }; // dòng 1–3: tiêu đề, thông tin, bộ lọc; dòng 4: tiêu đề cột
}
const binary = (u: Api, url: string) =>
  u.get(url).buffer(true).parse((res, cb) => {
    const chunks: Buffer[] = [];
    res.on('data', (c: Buffer) => chunks.push(c));
    res.on('end', () => cb(null, Buffer.concat(chunks)));
  });

beforeAll(async () => {
  const s = await setupProject('T6');
  ({ qaqc, gs } = s);
  P = s.projectId;
  await importRows(qaqc, P, [
    { block: '1', floor: '1', area: 'B1', workItem: 'Cửa nhôm kính', product: 'D1', quantity: 14 },
    { block: '1', floor: '2', area: 'A1', workItem: 'Vách kính', product: 'VK1', quantity: 6 },
    { block: '2', floor: '1', area: 'C1', workItem: 'Lan can kính', product: 'LC1', quantity: 5 },
  ]);
  const positions = await prisma.productPosition.findMany({ where: { projectId: P }, orderBy: { code: 'asc' } });
  // Gán đủ mọi tổ hợp trạng thái (vòng lặp qua COMBOS) — dữ liệu kiểm thử cho phân nhóm
  for (const [i, p] of positions.entries()) {
    const c = COMBOS[i % COMBOS.length];
    await prisma.productPosition.update({ where: { id: p.id }, data: { siteStatus: c.site, constructionStatus: c.construction, qualityStatus: c.quality, signStatus: c.sign } });
  }
  blocks = (await qaqc.get(`${base()}/tree`)).body.tree;
  // Một ít lỗi để kiểm thống kê lỗi theo bộ lọc
  const sev = (await qaqc.get('/api/categories?type=DEFECT_SEVERITY')).body.items[0].id;
  for (const p of positions.slice(0, 4)) {
    await gs.upload(`${base()}/defects`).field('payload', JSON.stringify({ positionId: p.id, severityId: sev, description: 'Lỗi thử' }));
  }
});

describe('Nhóm tiến độ', () => {
  it('mọi tổ hợp trạng thái thuộc đúng một nhóm, và phân nhóm trong bộ nhớ khớp điều kiện lọc database', async () => {
    const positions = await prisma.productPosition.findMany({ where: { projectId: P } });
    for (const p of positions) {
      const matches: string[] = [];
      for (const k of PROGRESS_KEYS) if ((await prisma.productPosition.count({ where: { AND: [{ id: p.id }, PROGRESS_WHERE[k]] } })) === 1) matches.push(k);
      expect(matches, `${p.code} ${p.qualityStatus}`).toEqual([progressOf(p)]);
    }
  });
});

describe('[Điều kiện hoàn thành] số trên Dashboard khớp với danh sách chi tiết khi bấm vào', () => {
  const filters = () => {
    const b1 = blocks.find((b) => b.code === '1')!;
    return [{}, { blockId: b1.id }, { blockId: b1.id, floorId: b1.floors[0].id }];
  };
  it('nhóm tiến độ, trạng thái chất lượng, hoàn thành — có và không có bộ lọc', async () => {
    for (const f of filters()) {
      const qs = new URLSearchParams(f as Record<string, string>).toString();
      const s = (await qaqc.get(`${base()}/stats?${qs}`)).body;
      const list = async (extra: string) => (await qaqc.get(`${base()}/positions?${qs}&${extra}&pageSize=1`)).body.total;
      const sum = Object.values(s.progress as Record<string, number>).reduce((a, b) => a + b, 0);
      expect(sum, 'các nhóm phủ hết vị trí').toBe(s.total);
      expect(await list('')).toBe(s.total);
      for (const k of PROGRESS_KEYS) expect(await list(`progress=${k}`), k).toBe(s.progress[k]);
      for (const [k, v] of Object.entries(s.quality as Record<string, number>)) expect(await list(`qualityStatus=${k}`), k).toBe(v);
      expect(await list('completed=true')).toBe(s.completed);
      // Ma trận Block × tầng cộng lại đúng bằng tổng
      const m = (await qaqc.get(`${base()}/reports/matrix?${qs}`)).body;
      const cells = m.blocks.flatMap((b: { floors: { id: string; total: number }[] }) => b.floors).filter((fl: { id: string }) => !('floorId' in f) || fl.id === (f as { floorId: string }).floorId);
      expect(cells.reduce((a: number, c: { total: number }) => a + c.total, 0)).toBe(s.total);
    }
  });

  it('lỗi, vật liệu, hồ sơ — có và không có bộ lọc', async () => {
    for (const f of filters()) {
      const qs = new URLSearchParams(f as Record<string, string>).toString();
      const s = (await qaqc.get(`${base()}/stats?${qs}`)).body;
      const total = async (url: string) => (await qaqc.get(`${base()}/${url}${url.includes('?') ? '&' : '?'}${qs}`)).body.total;
      expect(await total('defects')).toBe(s.defects.total);
      expect(await total('defects?status=NEW')).toBe(s.defects.byStatus.NEW);
      expect(await total('defects?overdue=true')).toBe(s.defects.overdue);
      expect(await total('material-inspections')).toBe(s.materials.total);
      expect(await total('documents')).toBe(s.documents.total);
    }
  });

  it('ma trận vị trí một tầng: đủ vị trí, có nhóm tiến độ và số lỗi mở', async () => {
    const fl = blocks.find((b) => b.code === '1')!.floors.find((x) => x.code === 'T01')!;
    const g = (await qaqc.get(`${base()}/reports/floor/${fl.id}`)).body;
    const cells = g.areas.flatMap((a: { positions: unknown[] }) => a.positions);
    expect(cells).toHaveLength(14);
    expect(cells.reduce((s: number, c: { openDefects: number }) => s + c.openDefects, 0)).toBe(4);
    expect(cells.every((c: { progress: string }) => PROGRESS_KEYS.includes(c.progress as never))).toBe(true);
  });
});

describe('Xuất Excel đúng danh sách đang lọc — không lưu file trên server', () => {
  it('vị trí / lỗi / báo cáo tổng hợp: số dòng khớp danh sách; có ghi nhật ký xuất', async () => {
    const b1 = blocks.find((b) => b.code === '1')!;
    const r = await binary(qaqc, `${base()}/exports/positions.xlsx?blockId=${b1.id}&progress=INSTALLED`);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('spreadsheetml');
    const { ws: pw, dataRows } = await readXlsx(r.body);
    // Bộ lọc ghi bằng tên dễ đọc, không phải mã nội bộ
    expect(String(pw.getRow(3).getCell(1).value)).toBe('Bộ lọc: Block 1   ·   Nhóm tiến độ Đã lắp – chờ nghiệm thu');
    expect(pw.getRow(1).getCell(1).value).toBe('DANH SÁCH VỊ TRÍ SẢN PHẨM');
    expect(dataRows).toBe((await qaqc.get(`${base()}/positions?blockId=${b1.id}&progress=INSTALLED`)).body.total);
    const dr = await binary(qaqc, `${base()}/exports/defects.xlsx?status=NEW`);
    expect((await readXlsx(dr.body)).dataRows).toBe((await qaqc.get(`${base()}/defects?status=NEW`)).body.total);
    const sm = await binary(qaqc, `${base()}/exports/summary.xlsx`);
    const { ws } = await readXlsx(sm.body);
    expect(ws.getRow(HEADER_ROW).getCell(1).value).toBe('Block');
    expect(ws.rowCount - HEADER_ROW - 1).toBe(3); // 3 tầng có vị trí + dòng TỔNG CỘNG
    const totalRow = ws.getRow(ws.rowCount);
    expect(totalRow.getCell(1).value).toBe('TỔNG CỘNG');
    expect((totalRow.getCell(3).value as { result: number }).result).toBe(await prisma.productPosition.count({ where: { projectId: P } }));
    for (const path of ['documents', 'material-inspections', 'installation-inspections', 'material-lots']) {
      expect((await binary(qaqc, `${base()}/exports/${path}.xlsx`)).status, path).toBe(200);
    }
    const logs = await qaqc.get(`${base()}/activity?action=EXPORT`);
    expect(logs.body.total).toBeGreaterThanOrEqual(7);
    // Không có file nào được lưu vào kho cho các lần xuất
    expect(await prisma.attachment.count({ where: { projectId: P, entityType: 'export' } })).toBe(0);
  });

});

describe('Bộ lọc đã lưu', () => {
  it('lưu / liệt kê / xoá theo từng người dùng', async () => {
    const r = await qaqc.post(`${base()}/saved-filters`, { page: 'defects', name: 'Lỗi quá hạn của tôi', query: 'overdue=true&open=true' });
    expect(r.status).toBe(201);
    expect((await qaqc.get(`${base()}/saved-filters?page=defects`)).body.items.map((x: { name: string }) => x.name)).toContain('Lỗi quá hạn của tôi');
    expect((await gs.get(`${base()}/saved-filters?page=defects`)).body.items).toHaveLength(0); // người khác không thấy
    await gs.del(`${base()}/saved-filters/${r.body.id}`); // người khác không xoá được
    expect((await qaqc.get(`${base()}/saved-filters?page=defects`)).body.items).toHaveLength(1);
    await qaqc.del(`${base()}/saved-filters/${r.body.id}`);
    expect((await qaqc.get(`${base()}/saved-filters?page=defects`)).body.items).toHaveLength(0);
  });
});

describe('Định dạng Excel', () => {
  it('tô màu ô trạng thái theo nội dung', () => {
    expect(toneOf('Đạt nghiệm thu TVGS')).toBe('good');
    expect(toneOf('Không đạt')).toBe('bad');
    expect(toneOf('Có')).toBe('bad'); // cột Quá hạn / Chặn trình
    expect(toneOf('Chờ kiểm tra lại')).toBe('warn');
    expect(toneOf('BL1-T05-B1-D1-01')).toBeNull();
  });
});
