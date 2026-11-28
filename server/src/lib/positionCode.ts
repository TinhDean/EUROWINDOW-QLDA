/**
 * Sinh mã vị trí theo quy tắc của dự án.
 * Token hỗ trợ: {block} {floor} {area} {axis} {product} {seq} {seq:N} (N = số chữ số, đệm 0).
 * Ví dụ quy tắc "{block}-{floor}-{area}-{product}-{seq:2}" → A-T05-AB-D1-01.
 */
export interface CodeParts {
  block: string;
  floor: string;
  area: string;
  axis?: string | null;
  product: string;
  seq: number;
}

/** Bỏ khoảng trắng và gạch nối bên trong từng thành phần để mã gọn (A-B → AB). */
const clean = (s: string | null | undefined) => (s ?? '').toString().trim().replace(/[\s\-_/]+/g, '').toUpperCase();

export function buildPositionCode(rule: string, p: CodeParts): string {
  const code = rule.replace(/\{(block|floor|area|axis|product|seq)(?::(\d+))?\}/g, (_m, token: string, width?: string) => {
    if (token === 'seq') return width ? String(p.seq).padStart(Number(width), '0') : String(p.seq);
    return clean((p as unknown as Record<string, string>)[token]);
  });
  // Gộp các dấu phân cách thừa khi một thành phần rỗng (ví dụ không có trục)
  return code.replace(/-{2,}/g, '-').replace(/^-|-$/g, '');
}

export function validateRule(rule: string): string | null {
  if (!rule.includes('{seq')) return 'Quy tắc phải có {seq} để mã là duy nhất';
  const unknown = rule.match(/\{[^}]*\}/g)?.filter((t) => !/^\{(block|floor|area|axis|product|seq)(:\d+)?\}$/.test(t));
  if (unknown?.length) return `Token không hợp lệ: ${unknown.join(', ')}`;
  return null;
}

/** Chuẩn hoá mã tầng: "5" → "T05", "t5" → "T05", "Mái" giữ nguyên dạng in hoa. */
export function normalizeFloorCode(raw: string): string {
  const s = raw.toString().trim();
  const m = /^(?:t|tầng|tang)?\s*(\d+)$/i.exec(s);
  if (m) return `T${m[1].padStart(2, '0')}`;
  return s.toUpperCase().replace(/\s+/g, '');
}

export function floorNameFromCode(code: string): string {
  const m = /^T(\d+)$/.exec(code);
  return m ? `Tầng ${Number(m[1])}` : code;
}
