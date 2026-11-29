import { prisma } from '../db.js';
import { buildPositionCode, floorNameFromCode, normalizeFloorCode } from './positionCode.js';

/** Cột của bảng nhập vị trí trên web (mục 3.3). */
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

/** Một dòng người dùng gõ trên bảng nhập (mọi ô là chữ; số lượng / STT có thể là số). */
export type RawRow = Partial<Record<ColKey, string | number | null>>;

/**
 * Tầng / khu vực cho phép ghi nhiều giá trị để khỏi gõ lặp:
 *   tầng "1-5" → T01..T05, "1,3,7" → T01, T03, T07; khu vực "B1,B2,A1".
 */
export function expandList(raw: string, kind: 'floor' | 'area'): string[] {
  const parts = raw.split(/[,;]/).map((x) => x.trim()).filter(Boolean);
  const out: string[] = [];
  for (const p of parts) {
    const m = kind === 'floor' ? /^(?:t|tầng|tang)?\s*(\d+)\s*[-–]\s*(?:t|tầng|tang)?\s*(\d+)$/i.exec(p) : null;
    if (m) {
      const [from, to] = [Number(m[1]), Number(m[2])].sort((x, y) => x - y);
      if (to - from > 200) throw new Error(`Khoảng tầng "${p}" quá lớn (tối đa 200 tầng)`);
      for (let n = from; n <= to; n++) out.push(String(n));
    } else out.push(p);
  }
  return out.length ? out : [''];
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

/**
 * Kiểm tra các dòng nhập trên web và trả bản xem trước (hợp lệ / lỗi / trùng mã).
 * Không ghi gì vào CSDL — bước xác nhận gọi lại hàm này để kiểm tra lần nữa với dữ liệu mới nhất.
 */
export async function validateRows(projectId: string, rule: string, rows: RawRow[]): Promise<ParseResult> {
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
  const newPt = new Map<string, string>(); // mã sản phẩm → workItemId (mới trong lần nhập)
  const newBlocks = new Set<string>();
  const newFloors = new Set<string>();
  const newAreas = new Set<string>();
  const seenInFile = new Set<string>();

  const items: PreviewItem[] = [];
  let totalRows = 0;
  const errorRowSet = new Set<number>();
  // Trải các dòng có nhiều tầng / nhiều khu vực thành từng dòng; giữ số dòng gốc trên bảng để báo lỗi đúng chỗ
  const expanded: { r: number; raw: Record<ColKey, string> }[] = [];
  rows.forEach((row, i) => {
    const raw = Object.fromEntries(IMPORT_COLUMNS.map((c) => [c.key, String(row[c.key] ?? '').trim()])) as Record<ColKey, string>;
    if (Object.values(raw).every((v) => v === '')) return;
    totalRows++;
    for (const floor of expandList(raw.floor, 'floor')) for (const area of expandList(raw.area, 'area')) expanded.push({ r: i + 1, raw: { ...raw, floor, area } });
  });
  if (expanded.length > MAX_ROWS) throw new Error(`Quá ${MAX_ROWS} dòng sau khi trải tầng / khu vực, vui lòng chia nhỏ`);

  for (const { r, raw } of expanded) {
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
        items.push({ ...base, status: 'DUPLICATE', code, seq, messages: [`Mã vị trí ${code} bị trùng trong bảng nhập`] });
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
