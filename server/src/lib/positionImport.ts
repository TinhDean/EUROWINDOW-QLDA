import ExcelJS from 'exceljs';
import { prisma } from '../db.js';
import { buildPositionCode, floorNameFromCode, normalizeFloorCode } from './positionCode.js';

/** Cột của file mẫu nhập vị trí (mục 3.3). */
export const IMPORT_COLUMNS = [
  { key: 'block', header: 'Block', required: true, width: 10 },
  { key: 'floor', header: 'Tầng', required: true, width: 10 },
  { key: 'area', header: 'Khu vực', required: true, width: 12 },
  { key: 'axis', header: 'Trục', required: false, width: 10 },
  { key: 'workItem', header: 'Hạng mục', required: true, width: 20 },
  { key: 'product', header: 'Mã sản phẩm', required: true, width: 14 },
  { key: 'quantity', header: 'Số lượng', required: false, width: 10 },
  { key: 'seq', header: 'STT', required: false, width: 8 },
  { key: 'designSize', header: 'Kích thước thiết kế', required: false, width: 20 },
  { key: 'drawingRef', header: 'Bản vẽ tham chiếu', required: false, width: 22 },
  { key: 'note', header: 'Ghi chú', required: false, width: 24 },
  { key: 'code', header: 'Mã vị trí (tuỳ chọn)', required: false, width: 22 },
] as const;
type ColKey = (typeof IMPORT_COLUMNS)[number]['key'];

export const MAX_QUANTITY_PER_ROW = 500;
export const MAX_ROWS = 20000;

export const normalizeText = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if ('richText' in v) return v.richText.map((r) => r.text).join('').trim();
    if ('result' in v) return cellText(v.result as ExcelJS.CellValue);
    if ('text' in v) return String(v.text).trim();
    return '';
  }
  return String(v).trim();
}

export async function buildTemplate(workItems: { name: string }[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Vi tri san pham');
  ws.columns = IMPORT_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } };
  IMPORT_COLUMNS.forEach((c, i) => {
    if (c.required) header.getCell(i + 1).value = `${c.header} *`;
  });
  ws.addRow({ block: '1', floor: '5', area: 'B1', axis: 'A-B', workItem: workItems[0]?.name ?? 'Cửa nhôm kính', product: 'D1', quantity: 2, seq: '', designSize: '', drawingRef: '', note: 'Dòng ví dụ - xoá trước khi nhập' });
  ws.views = [{ state: 'frozen', ySplit: 1 }];

  const guide = wb.addWorksheet('Huong dan');
  guide.columns = [{ width: 28 }, { width: 90 }];
  const lines: [string, string][] = [
    ['Cột', 'Hướng dẫn'],
    ['Block *', 'Số Block, ví dụ 1. Block chưa có sẽ được tạo mới.'],
    ['Tầng *', 'Mã tầng, ví dụ T05 hoặc 5 (tự chuẩn hoá thành T05).'],
    ['Khu vực *', 'Mã phòng / khu vực trong tầng, ví dụ B1, A2, C1.'],
    ['Trục', 'Trục công trình, ví dụ A-B.'],
    ['Hạng mục *', 'Tên hoặc mã hạng mục theo danh mục (xem danh sách bên dưới).'],
    ['Mã sản phẩm *', 'Mã theo bản vẽ, ví dụ D1, W3, LC2. Mã chưa có sẽ được tạo mới với hạng mục của dòng.'],
    ['Số lượng', `Số vị trí giống nhau cần tạo (mặc định 1, tối đa ${MAX_QUANTITY_PER_ROW}). Hệ thống đánh số thứ tự tiếp theo.`],
    ['STT', 'Số thứ tự cụ thể (nếu có). Khi Số lượng > 1, đây là số bắt đầu.'],
    ['Kích thước thiết kế', 'Chỉ nhập khi có trong bản vẽ được duyệt, ví dụ 1200x2400.'],
    ['Bản vẽ tham chiếu', 'Số bản vẽ và revision, ví dụ SD-A-05 Rev.02.'],
    ['Mã vị trí (tuỳ chọn)', 'Để trống để sinh theo quy tắc của dự án. Chỉ dùng khi Số lượng = 1.'],
    ['', ''],
    ['Hạng mục hợp lệ', workItems.map((w) => w.name).join('; ')],
  ];
  lines.forEach((l, i) => {
    const r = guide.addRow(l);
    if (i === 0) r.font = { bold: true };
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export interface PreviewItem {
  rowNumber: number;
  status: 'VALID' | 'ERROR' | 'DUPLICATE';
  messages: string[];
  code?: string;
  seq?: number;
  block: string;
  floor: string;
  area: string;
  axis?: string;
  workItem: string;
  workItemId?: string;
  product: string;
  designSize?: string;
  drawingRef?: string;
  note?: string;
}

export interface ParseResult {
  items: PreviewItem[];
  totalRows: number;
  summary: {
    valid: number;
    error: number;
    duplicate: number;
    errorRows: number;
    newBlocks: string[];
    newFloors: string[];
    newAreas: string[];
    newProductTypes: string[];
  };
}

export async function parseImport(projectId: string, rule: string, buffer: Buffer): Promise<ParseResult> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw new Error('File không đọc được. Vui lòng dùng file .xlsx theo mẫu.');
  }
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('File không có dữ liệu');

  // Xác định cột theo tiêu đề (cho phép đổi thứ tự cột, có/không dấu *)
  const headerRow = ws.getRow(1);
  const colIndex = new Map<ColKey, number>();
  headerRow.eachCell((cell, col) => {
    const h = normalizeText(cellText(cell.value).replace(/\*/g, ''));
    const found = IMPORT_COLUMNS.find((c) => normalizeText(c.header) === h || (c.key === 'code' && h.startsWith('ma vi tri')));
    if (found) colIndex.set(found.key, col);
  });
  const missingCols = IMPORT_COLUMNS.filter((c) => c.required && !colIndex.has(c.key)).map((c) => c.header);
  if (missingCols.length) throw new Error(`File thiếu cột bắt buộc: ${missingCols.join(', ')}`);

  const [workItems, productTypes, blocks, floors, areas, existing] = await Promise.all([
    prisma.category.findMany({ where: { type: 'WORK_ITEM' } }),
    prisma.productType.findMany({ where: { projectId, voidedAt: null }, include: { workItem: true } }),
    prisma.block.findMany({ where: { projectId } }),
    prisma.floor.findMany({ where: { projectId }, include: { block: true } }),
    prisma.area.findMany({ where: { projectId }, include: { floor: true, block: true } }),
    prisma.productPosition.findMany({
      where: { projectId },
      select: { code: true, seq: true, area: { select: { code: true } }, floor: { select: { code: true } }, block: { select: { code: true } }, productType: { select: { code: true } } },
    }),
  ]);
  const workItemByKey = new Map<string, (typeof workItems)[number]>();
  for (const w of workItems) {
    workItemByKey.set(normalizeText(w.name), w);
    workItemByKey.set(normalizeText(w.code), w);
  }
  const ptByCode = new Map(productTypes.map((p) => [p.code, p]));
  const blockCodes = new Set(blocks.map((b) => b.code));
  const floorKeys = new Set(floors.map((f) => `${f.block.code}|${f.code}`));
  const areaKeys = new Set(areas.map((a) => `${a.block.code}|${a.floor.code}|${a.code}`));
  const usedCodes = new Set(existing.map((e) => e.code));
  const maxSeq = new Map<string, number>();
  for (const e of existing) {
    const k = `${e.block.code}|${e.floor.code}|${e.area.code}|${e.productType.code}`;
    maxSeq.set(k, Math.max(maxSeq.get(k) ?? 0, e.seq ?? 0));
  }
  const newPt = new Map<string, string>(); // product code → workItemId (mới trong file)
  const newBlocks = new Set<string>();
  const newFloors = new Set<string>();
  const newAreas = new Set<string>();
  const seenInFile = new Set<string>();

  const items: PreviewItem[] = [];
  let totalRows = 0;
  const errorRowSet = new Set<number>();
  const get = (row: ExcelJS.Row, key: ColKey) => {
    const idx = colIndex.get(key);
    return idx ? cellText(row.getCell(idx).value) : '';
  };

  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const raw = Object.fromEntries(IMPORT_COLUMNS.map((c) => [c.key, get(row, c.key)])) as Record<ColKey, string>;
    if (Object.values(raw).every((v) => v === '')) continue;
    totalRows++;
    if (totalRows > MAX_ROWS) throw new Error(`File vượt quá ${MAX_ROWS} dòng, vui lòng chia nhỏ`);

    const messages: string[] = [];
    const block = raw.block.toUpperCase().replace(/\s+/g, '');
    const floor = raw.floor ? normalizeFloorCode(raw.floor) : '';
    const area = raw.area.toUpperCase().replace(/\s+/g, '');
    const product = raw.product.toUpperCase().replace(/\s+/g, '');
    if (!block) messages.push('Thiếu Block');
    if (!floor) messages.push('Thiếu Tầng');
    if (!area) messages.push('Thiếu Khu vực');
    if (!product) messages.push('Thiếu Mã sản phẩm');
    const wi = raw.workItem ? workItemByKey.get(normalizeText(raw.workItem)) : undefined;
    if (!raw.workItem) messages.push('Thiếu Hạng mục');
    else if (!wi) messages.push(`Hạng mục "${raw.workItem}" không có trong danh mục`);
    else if (!wi.active) messages.push(`Hạng mục "${raw.workItem}" đã ngừng sử dụng`);

    let quantity = 1;
    if (raw.quantity) {
      quantity = Number(raw.quantity);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY_PER_ROW) {
        messages.push(`Số lượng phải là số nguyên từ 1 đến ${MAX_QUANTITY_PER_ROW}`);
        quantity = 1;
      }
    }
    let startSeq: number | undefined;
    if (raw.seq) {
      startSeq = Number(raw.seq);
      if (!Number.isInteger(startSeq) || startSeq < 1) {
        messages.push('STT phải là số nguyên dương');
        startSeq = undefined;
      }
    }
    if (raw.code && quantity > 1) messages.push('Chỉ nhập Mã vị trí khi Số lượng = 1');

    if (product && wi) {
      const ex = ptByCode.get(product);
      if (ex && ex.workItemId !== wi.id) messages.push(`Mã sản phẩm ${product} đã thuộc hạng mục "${ex.workItem.name}"`);
      const nw = newPt.get(product);
      if (!ex && nw && nw !== wi.id) messages.push(`Mã sản phẩm ${product} khai báo khác hạng mục ở dòng trước`);
    }

    const base = {
      rowNumber: r,
      block,
      floor,
      area,
      axis: raw.axis || undefined,
      workItem: raw.workItem,
      workItemId: wi?.id,
      product,
      designSize: raw.designSize || undefined,
      drawingRef: raw.drawingRef || undefined,
      note: raw.note || undefined,
    };
    if (messages.length) {
      errorRowSet.add(r);
      items.push({ ...base, status: 'ERROR', messages });
      continue;
    }

    if (!blockCodes.has(block)) newBlocks.add(block);
    if (!floorKeys.has(`${block}|${floor}`)) newFloors.add(`${block}/${floor}`);
    if (!areaKeys.has(`${block}|${floor}|${area}`)) newAreas.add(`${block}/${floor}/${area}`);
    if (!ptByCode.has(product) && !newPt.has(product)) newPt.set(product, wi!.id);

    const seqKey = `${block}|${floor}|${area}|${product}`;
    for (let i = 0; i < quantity; i++) {
      const seq = startSeq !== undefined ? startSeq + i : (maxSeq.get(seqKey) ?? 0) + 1;
      if (startSeq === undefined || seq > (maxSeq.get(seqKey) ?? 0)) maxSeq.set(seqKey, Math.max(maxSeq.get(seqKey) ?? 0, seq));
      const code = raw.code
        ? raw.code.toUpperCase().replace(/\s+/g, '')
        : buildPositionCode(rule, { block, floor, area, axis: raw.axis, product, seq });
      if (usedCodes.has(code)) {
        items.push({ ...base, status: 'DUPLICATE', code, seq, messages: [`Mã vị trí ${code} đã có trong dự án`] });
      } else if (seenInFile.has(code)) {
        items.push({ ...base, status: 'DUPLICATE', code, seq, messages: [`Mã vị trí ${code} bị trùng trong file`] });
      } else {
        seenInFile.add(code);
        items.push({ ...base, status: 'VALID', code, seq, messages: [] });
      }
    }
  }

  return {
    items,
    totalRows,
    summary: {
      valid: items.filter((i) => i.status === 'VALID').length,
      error: items.filter((i) => i.status === 'ERROR').length,
      duplicate: items.filter((i) => i.status === 'DUPLICATE').length,
      errorRows: errorRowSet.size,
      newBlocks: [...newBlocks],
      newFloors: [...newFloors],
      newAreas: [...newAreas],
      newProductTypes: [...newPt.keys()],
    },
  };
}

export { floorNameFromCode };
