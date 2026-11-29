import ExcelJS from 'exceljs';
import type { Request, Response } from 'express';
import { prisma } from '../db.js';
import { logActivity } from './audit.js';

/**
 * Xuất Excel TỐI ƯU: tạo workbook trong bộ nhớ và ghi thẳng ra luồng phản hồi (stream) —
 * không lưu file trên server, không tốn kho lưu trữ. Mỗi lần xuất ghi nhật ký (mục 9.3).
 *
 * Bố cục mỗi sheet (giống nhau cho mọi báo cáo để dễ đọc):
 *   dòng 1  TIÊU ĐỀ (chữ lớn, in đậm)
 *   dòng 2  Dự án · thời điểm xuất · người xuất · số dòng
 *   dòng 3  Bộ lọc đang áp dụng — ghi bằng TÊN (Block 1, Tầng 5...) chứ không phải mã nội bộ
 *   dòng 4  Hàng tiêu đề cột (nền xanh đậm, chữ trắng, có bộ lọc, cố định khi cuộn)
 *   dòng 5+ Dữ liệu: kẻ ô, dòng xen màu, ngày dạng dd/mm/yyyy, cột trạng thái tô màu theo nội dung
 *   cuối    Dòng TỔNG CỘNG (chỉ khi có cột cộng dồn)
 * In ấn: khổ A4 ngang, vừa 1 trang chiều ngang, lặp hàng tiêu đề mỗi trang, chân trang "Trang x/y".
 */
export interface ColumnSpec {
  header: string;
  key: string;
  width?: number;
  numFmt?: string;
  /** Cộng dồn ở dòng TỔNG CỘNG */
  sum?: boolean;
  /** Tô màu ô theo nội dung (Đạt → xanh, Không đạt / Quá hạn → đỏ, Chờ / Đang → vàng) */
  status?: boolean;
  /** Ô chữ dài: cho xuống dòng */
  wrap?: boolean;
}
export interface SheetSpec {
  name: string;
  /** Tiêu đề lớn ở dòng 1; mặc định "DANH SÁCH " + tên sheet */
  title?: string;
  columns: ColumnSpec[];
  rows: Record<string, unknown>[];
  /** Dòng mô tả bộ lọc (dùng describeFilter) */
  note?: string;
}

/** Giới hạn số dòng mỗi lần xuất để không làm nghẽn server; vượt thì yêu cầu lọc hẹp hơn. */
export const MAX_EXPORT_ROWS = 20000;
/** Hàng tiêu đề cột; dữ liệu bắt đầu ở dòng kế tiếp. */
export const HEADER_ROW = 4;

const C = {
  brand: 'FF1F4E79',
  brandLight: 'FFDCE6F1',
  zebra: 'FFF5F8FC',
  border: 'FFC9D3DF',
  muted: 'FF5B6B7C',
  white: 'FFFFFFFF',
  good: { fill: 'FFE3F4E6', font: 'FF1E6B30' },
  bad: { fill: 'FFFCE4E4', font: 'FF9B1C1C' },
  warn: { fill: 'FFFFF3D6', font: 'FF8A5A00' },
};

/** Tông màu theo nội dung ô trạng thái. Không khớp từ khoá nào → không tô. */
export function toneOf(text: string): 'good' | 'bad' | 'warn' | null {
  const t = text.toLowerCase();
  if (!t) return null;
  if (/không đạt|bị trả về|quá hạn|nghiêm trọng|không chấp nhận|không duyệt|bị vướng|cách ly|yêu cầu khắc phục|đang khắc phục|^có$/.test(t)) return 'bad';
  if (/^đạt|hoàn thành|đã ký duyệt|đã duyệt|đã đóng|đóng lỗi|đã ký đủ|được dùng|xác nhận đạt|^a —|đã khắc phục/.test(t)) return 'good';
  if (/chờ|đang|chưa|trình|kèm ý kiến|^b —|một phần/.test(t)) return 'warn';
  return null;
}

const thin = (argb: string): Partial<ExcelJS.Borders> => {
  const s = { style: 'thin' as const, color: { argb } };
  return { top: s, left: s, bottom: s, right: s };
};

export async function sendWorkbook(req: Request, res: Response, fileName: string, sheets: SheetSpec[], summary: string) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'EUROWINDOW QA/QC';
  wb.created = new Date();
  const project = req.ctx?.project;
  const who = req.user?.fullName ?? '';
  for (const sh of sheets) writeSheet(wb, sh, { project: project ? `${project.code} — ${project.name}` : '', who });
  const total = sheets.reduce((s, x) => s + x.rows.length, 0);
  await logActivity(req, { action: 'EXPORT', entityType: 'export', summary: `${summary} (${total} dòng)`, after: { query: req.query } });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`);
  await wb.xlsx.write(res);
  res.end();
}

function writeSheet(wb: ExcelJS.Workbook, sh: SheetSpec, meta: { project: string; who: string }) {
  const n = sh.columns.length;
  const ws = wb.addWorksheet(sh.name.slice(0, 31), {
    views: [{ state: 'frozen', ySplit: HEADER_ROW, xSplit: 1, showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: `${HEADER_ROW}:${HEADER_ROW}`, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.3, footer: 0.3 } },
    headerFooter: { oddFooter: `&L${meta.project}&RTrang &P/&N` },
  });
  ws.columns = sh.columns.map((c) => ({ key: c.key, width: c.width ?? 16 }));

  // ── Dòng 1–3: tiêu đề, thông tin, bộ lọc (gộp ô trên toàn bộ chiều ngang)
  const banner = (row: number, text: string, font: Partial<ExcelJS.Font>, height: number) => {
    ws.mergeCells(row, 1, row, Math.max(n, 1));
    const cell = ws.getCell(row, 1);
    cell.value = text;
    cell.font = { name: 'Calibri', ...font };
    cell.alignment = { vertical: 'middle', wrapText: true };
    ws.getRow(row).height = height;
  };
  banner(1, (sh.title ?? `Danh sách ${sh.name.toLowerCase()}`).toUpperCase(), { size: 15, bold: true, color: { argb: C.brand } }, 26);
  banner(2, [meta.project && `Dự án: ${meta.project}`, `Xuất lúc ${new Date().toLocaleString('vi-VN')}`, meta.who && `Người xuất: ${meta.who}`, `${sh.rows.length.toLocaleString('vi-VN')} dòng`].filter(Boolean).join('   ·   '), { size: 10, color: { argb: C.muted } }, 18);
  banner(3, sh.note ?? 'Bộ lọc: không lọc', { size: 10, italic: true, color: { argb: C.muted } }, 18);

  // ── Dòng 4: tiêu đề cột
  const header = ws.getRow(HEADER_ROW);
  sh.columns.forEach((c, i) => {
    const cell = header.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true, color: { argb: C.white }, size: 11 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.brand } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = thin(C.brand);
  });
  header.height = 32;

  // ── Dữ liệu
  sh.rows.forEach((r, idx) => {
    const row = ws.addRow(sh.columns.map((c) => normalize(r[c.key])));
    sh.columns.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      const v = cell.value;
      cell.border = thin(C.border);
      cell.alignment = { vertical: 'middle', wrapText: !!c.wrap, horizontal: typeof v === 'number' ? 'right' : v instanceof Date ? 'center' : 'left' };
      if (idx % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.zebra } };
      if (v instanceof Date) cell.numFmt = 'dd/mm/yyyy';
      else if (typeof v === 'number') cell.numFmt = c.numFmt ?? (Number.isInteger(v) ? '#,##0' : '#,##0.##');
      if (c.status && typeof v === 'string') {
        const tone = toneOf(v);
        if (tone) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C[tone].fill } };
          cell.font = { color: { argb: C[tone].font }, bold: tone === 'bad' };
        }
      }
    });
    // Cột đầu là mã (mã vị trí, mã phiếu...) → in đậm cho dễ dò
    const first = row.getCell(1);
    first.font = { ...(first.font ?? {}), bold: true };
  });

  // ── Dòng tổng cộng
  if (sh.columns.some((c) => c.sum) && sh.rows.length) {
    const first = HEADER_ROW + 1;
    const last = HEADER_ROW + sh.rows.length;
    const tr = ws.addRow(sh.columns.map((c, i) => (i === 0 ? 'TỔNG CỘNG' : c.sum ? { formula: `SUM(${col(i + 1)}${first}:${col(i + 1)}${last})`, result: sum(sh.rows, c.key) } : '')));
    tr.eachCell({ includeEmpty: true }, (cell, i) => {
      cell.font = { bold: true, color: { argb: C.brand } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.brandLight } };
      cell.border = { ...thin(C.border), top: { style: 'medium', color: { argb: C.brand } } };
      cell.alignment = { vertical: 'middle', horizontal: i === 1 ? 'left' : 'right' };
      if (sh.columns[i - 1]?.sum) cell.numFmt = sh.columns[i - 1].numFmt ?? '#,##0';
    });
  }

  ws.autoFilter = { from: { row: HEADER_ROW, column: 1 }, to: { row: HEADER_ROW, column: n } };
  autoWidth(ws, sh);
}

/** Độ rộng cột theo nội dung thực tế (trong khoảng [độ rộng khai báo, 60]); ô xuống dòng giữ độ rộng khai báo. */
function autoWidth(ws: ExcelJS.Worksheet, sh: SheetSpec) {
  sh.columns.forEach((c, i) => {
    if (c.wrap) return;
    let max = Math.max(...c.header.split(' ').map((w) => w.length), 6);
    for (const r of sh.rows.slice(0, 2000)) {
      const v = normalize(r[c.key]);
      const len = v instanceof Date ? 10 : String(v).length;
      if (len > max) max = len;
    }
    ws.getColumn(i + 1).width = Math.min(Math.max(c.width ?? 8, max + 2), 60);
  });
}

const col = (i: number) => {
  let s = '';
  for (let n = i; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};
const sum = (rows: Record<string, unknown>[], key: string) => rows.reduce((s, r) => s + (typeof r[key] === 'number' ? (r[key] as number) : 0), 0);

function normalize(v: unknown): ExcelJS.CellValue {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v;
  if (typeof v === 'object') return JSON.stringify(v);
  return v as string | number | boolean;
}

/**
 * Ngày cho ô Excel: lấy ngày theo giờ Việt Nam rồi tạo mốc 00:00 UTC cùng ngày —
 * Excel không có múi giờ, làm vậy để 01/12 không bị hiện thành 30/11.
 */
export const xlDate = (v?: Date | null) => (v ? new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate())) : null);

export const stamp = () => new Date().toISOString().slice(0, 10);

const FILTER_LABEL: Record<string, string> = {
  search: 'Tìm',
  blockId: 'Block',
  floorId: 'Tầng',
  areaId: 'Khu vực',
  workItemId: 'Hạng mục',
  productTypeId: 'Mã SP',
  typeId: 'Loại',
  severityId: 'Mức độ',
  supplierId: 'Nhà cung cấp',
  teamId: 'Đội thi công',
  responsibleOrgId: 'Đơn vị',
  assigneeId: 'Người xử lý',
  from: 'Từ ngày',
  to: 'Đến ngày',
  status: 'Trạng thái',
  stage: 'Công đoạn',
  source: 'Nguồn',
  progress: 'Nhóm tiến độ',
  siteStatus: 'Mặt bằng',
  constructionStatus: 'Thi công',
  qualityStatus: 'Chất lượng',
  signStatus: 'Biên bản',
  overdue: 'Quá hạn',
  open: 'Đang mở',
  completed: 'Hoàn thành',
  lotNo: 'Mã lô',
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Mô tả bộ lọc bằng chữ dễ đọc: "Bộ lọc: Block 1 · Tầng T05 · Từ ngày 01/11/2026".
 * Mã nội bộ (uuid) được đổi sang tên; giá trị trạng thái đổi qua bảng nhãn truyền vào (nếu có).
 */
export async function describeFilter(req: Request, valueLabels: Record<string, Record<string, string>> = {}): Promise<string> {
  const entries = Object.entries(req.query)
    .filter(([k, v]) => typeof v === 'string' && v !== '' && !['page', 'pageSize', 'sort', 'tab'].includes(k))
    .map(([k, v]) => [k, v as string] as const);
  if (!entries.length) return 'Bộ lọc: không lọc — toàn bộ dữ liệu của dự án';
  const ids = entries.map(([, v]) => v).filter((v) => UUID.test(v));
  const names = new Map<string, string>();
  if (ids.length) {
    const where = { where: { id: { in: ids } } };
    const [blocks, floors, areas, cats, pts, orgs, users] = await Promise.all([
      prisma.block.findMany({ ...where, select: { id: true, code: true } }),
      prisma.floor.findMany({ ...where, select: { id: true, code: true, block: { select: { code: true } } } }),
      prisma.area.findMany({ ...where, select: { id: true, code: true } }),
      prisma.category.findMany({ ...where, select: { id: true, name: true } }),
      prisma.productType.findMany({ ...where, select: { id: true, code: true } }),
      prisma.organization.findMany({ ...where, select: { id: true, name: true } }),
      prisma.user.findMany({ ...where, select: { id: true, fullName: true } }),
    ]);
    blocks.forEach((x) => names.set(x.id, x.code));
    floors.forEach((x) => names.set(x.id, `${x.code} (Block ${x.block.code})`));
    areas.forEach((x) => names.set(x.id, x.code));
    cats.forEach((x) => names.set(x.id, x.name));
    pts.forEach((x) => names.set(x.id, x.code));
    orgs.forEach((x) => names.set(x.id, x.name));
    users.forEach((x) => names.set(x.id, x.fullName));
  }
  const fmt = (k: string, v: string) => {
    if (names.has(v)) return names.get(v)!;
    if (valueLabels[k]?.[v]) return valueLabels[k][v];
    if (v === 'true') return 'Có';
    if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10).split('-').reverse().join('/');
    return v;
  };
  return `Bộ lọc: ${entries.map(([k, v]) => `${FILTER_LABEL[k] ?? k} ${fmt(k, v)}`).join('   ·   ')}`;
}
