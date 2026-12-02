/**
 * ĐO HIỆU NĂNG các màn hình chính trên dự án lớn (mặc định dự án PERF — tạo bằng prisma/perf-seed.ts).
 *
 * Chạy API ngay trong tiến trình (không cần bật server), đăng nhập bằng tài khoản mẫu Giám đốc dự án,
 * gọi mỗi endpoint vài lần và in thời gian trung vị / chậm nhất. Endpoint nào vượt ngưỡng bị đánh dấu.
 *
 *   npx tsx scripts/bench.ts                 dự án PERF, 5 lần mỗi endpoint
 *   npx tsx scripts/bench.ts A 10            dự án A, 10 lần
 */
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';

const PROJECT = process.argv[2] ?? 'PERF';
const RUNS = Number(process.argv[3] ?? 5);
const PASSWORD = process.env.SEED_DEMO_PASSWORD ?? 'Demo@1234';
/** Ngưỡng (ms): danh sách / Dashboard phải dưới 500 ms; xuất Excel toàn bộ dự án dưới 5 giây. */
const LIMIT_LIST = 500;
const LIMIT_EXPORT = 5000;

const app = createApp();

async function login(email: string) {
  const r = await request(app).post('/api/auth/login').send({ email, password: PASSWORD });
  if (r.status !== 200) throw new Error(`Đăng nhập ${email} thất bại: ${r.status}`);
  return r.body.token as string;
}

interface Case {
  name: string;
  run: () => request.Test;
  limit?: number;
  size?: (r: request.Response) => string;
}

async function main() {
  const project = await prisma.project.findUniqueOrThrow({ where: { code: PROJECT } });
  const token = await login('gdda@eurowindow.local');
  const qaqc = await login('qaqc@eurowindow.local');
  const base = `/api/projects/${project.id}`;
  const get = (url: string, t = token) => () => request(app).get(base + url).set('Authorization', `Bearer ${t}`);

  const [block] = await prisma.block.findMany({ where: { projectId: project.id }, orderBy: { sortOrder: 'asc' }, take: 1 });
  const floor = await prisma.floor.findFirstOrThrow({ where: { blockId: block.id }, orderBy: { sortOrder: 'desc' } });
  const position = await prisma.productPosition.findFirstOrThrow({ where: { projectId: project.id, defects: { some: {} } } });
  const inspection = await prisma.installationInspection.findFirst({ where: { projectId: project.id }, orderBy: { code: 'asc' } });
  const totals = {
    positions: await prisma.productPosition.count({ where: { projectId: project.id } }),
    defects: await prisma.defect.count({ where: { projectId: project.id } }),
    rounds: await prisma.inspectionRound.count({ where: { projectId: project.id } }),
  };
  // Nhập hàng loạt trên web: 40 dòng, mỗi dòng 1 tầng × 1 khu × 25 sản phẩm = 1.000 vị trí (chỉ xem trước, không ghi)
  const bulk = Array.from({ length: 40 }, (_, i) => ({ block: block.code, floor: `${100 + i}`, area: 'Z', workItem: 'Cửa nhôm kính', product: 'D1', quantity: 25 }));

  const items = (r: request.Response) => (r.body?.total !== undefined ? `${r.body.items?.length}/${r.body.total}` : '');
  const bytes = (r: request.Response) => `${Math.round((Buffer.isBuffer(r.body) ? r.body.length : 0) / 1024)} KB`;
  const cases: Case[] = [
    { name: 'Dashboard (stats)', run: get('/stats') },
    { name: 'Dashboard lọc Block', run: get(`/stats?blockId=${block.id}`) },
    { name: 'Ma trận Block × tầng', run: get('/reports/matrix') },
    { name: 'Ma trận vị trí 1 tầng', run: get(`/reports/floor/${floor.id}`) },
    { name: 'Cây cấu trúc', run: get('/tree') },
    { name: 'Vị trí — trang 1', run: get('/positions'), size: items },
    { name: 'Vị trí — lọc Block+nhóm', run: get(`/positions?blockId=${block.id}&progress=FIXING`), size: items },
    { name: 'Vị trí — tìm kiếm', run: get('/positions?search=D2-0'), size: items },
    { name: 'Vị trí — trang cuối', run: get('/positions?page=50'), size: items },
    { name: 'Chi tiết vị trí', run: get(`/positions/${position.id}`) },
    { name: 'Lần kiểm tra của vị trí', run: get(`/positions/${position.id}/rounds`) },
    { name: 'Lỗi — trang 1', run: get('/defects'), size: items },
    { name: 'Lỗi — quá hạn', run: get('/defects?overdue=true'), size: items },
    { name: 'Lỗi — sắp theo vị trí', run: get('/defects?sort=position'), size: items },
    { name: 'Thống kê lỗi', run: get('/defect-stats') },
    { name: 'Phiếu nghiệm thu LĐ', run: get('/installation-inspections'), size: items },
    ...(inspection ? [{ name: 'Chi tiết phiếu nghiệm thu', run: get(`/installation-inspections/${inspection.id}`) }] : []),
    { name: 'Nhật ký thao tác', run: get('/activity'), size: items },
    { name: 'Thông báo', run: () => request(app).get('/api/notifications').set('Authorization', `Bearer ${token}`) },
    { name: 'Nhập web — xem trước 1.000', run: () => request(app).post(`${base}/imports/preview`).set('Authorization', `Bearer ${qaqc}`).send({ rows: bulk }), limit: 2000 },
    { name: 'Excel — vị trí (toàn bộ)', run: get('/exports/positions.xlsx'), limit: LIMIT_EXPORT, size: bytes },
    { name: 'Excel — lỗi (toàn bộ)', run: get('/exports/defects.xlsx'), limit: LIMIT_EXPORT, size: bytes },
    { name: 'Excel — tổng hợp', run: get('/exports/summary.xlsx'), limit: LIMIT_EXPORT, size: bytes },
  ];

  console.log(`\nDự án ${project.code}: ${totals.positions.toLocaleString('vi-VN')} vị trí · ${totals.rounds.toLocaleString('vi-VN')} lần kiểm tra · ${totals.defects.toLocaleString('vi-VN')} lỗi — ${RUNS} lần / endpoint\n`);
  console.log(`${'Endpoint'.padEnd(30)} ${'Trung vị'.padStart(9)} ${'Chậm nhất'.padStart(10)}  Ngưỡng   Kết quả`);
  let slow = 0;
  for (const c of cases) {
    const times: number[] = [];
    let last: request.Response | undefined;
    for (let i = 0; i < RUNS + 1; i++) {
      const t = performance.now();
      // File Excel: gom thành Buffer để đo đúng kích thước tải về
      const r = await c.run().buffer(true).parse((res, cb) => {
        if (!/spreadsheetml/.test(String(res.headers['content-type']))) {
          let text = '';
          res.setEncoding('utf8');
          res.on('data', (d: string) => (text += d));
          res.on('end', () => cb(null, text ? JSON.parse(text) : null));
          return;
        }
        const chunks: Buffer[] = [];
        res.on('data', (d: Buffer) => chunks.push(d));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
      const ms = performance.now() - t;
      if (r.status >= 400) throw new Error(`${c.name} → ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
      if (i > 0) times.push(ms); // lần đầu là khởi động (nạp cache truy vấn), không tính
      last = r;
    }
    times.sort((a, b) => a - b);
    const median = times[Math.floor(times.length / 2)];
    const max = times[times.length - 1];
    const limit = c.limit ?? LIMIT_LIST;
    const ok = median <= limit;
    if (!ok) slow++;
    console.log(`${c.name.padEnd(30)} ${`${median.toFixed(0)} ms`.padStart(9)} ${`${max.toFixed(0)} ms`.padStart(10)}  ${`${limit}`.padStart(5)}    ${ok ? 'OK ' : 'CHẬM'} ${c.size && last ? c.size(last) : ''}`);
  }
  console.log(slow ? `\n${slow} endpoint vượt ngưỡng` : '\nTất cả endpoint trong ngưỡng');
  process.exitCode = slow ? 1 : 0;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
