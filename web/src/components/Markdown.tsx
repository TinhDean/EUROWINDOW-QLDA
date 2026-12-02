import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';

/**
 * Hiển thị Markdown cho các trang hướng dẫn — tự viết, không thêm thư viện.
 * Chỉ hỗ trợ đúng phần cú pháp mà các file hướng dẫn dùng: tiêu đề, đoạn văn, danh sách (lồng nhau),
 * bảng, trích dẫn (>), khối code (```), đường kẻ (---), chữ đậm / nghiêng, `code`, liên kết.
 */

type Block =
  | { type: 'h'; level: number; text: string; id: string }
  | { type: 'p'; text: string }
  | { type: 'hr' }
  | { type: 'code'; text: string }
  | { type: 'quote'; blocks: Block[] }
  | { type: 'table'; head: string[]; rows: string[][] }
  | { type: 'list'; ordered: boolean; start: number; items: { text: string; children: Block[] }[] };

/** Mã neo cho tiêu đề tiếng Việt: "6.5. Bộ phận hồ sơ" → "65-bo-phan-ho-so". */
export function slugify(s: string) {
  return s
    .replace(/[*`]/g, '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const LIST_RE = /^(\s*)([-*]|\d+\.)\s+(.*)$/;
const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

function parseList(lines: string[], i: number): [Block, number] {
  const first = LIST_RE.exec(lines[i])!;
  const indent = first[1].length;
  const ordered = /\d/.test(first[2]);
  const items: { text: string; children: Block[] }[] = [];
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      // Dòng trống: danh sách tiếp tục nếu dòng có chữ kế tiếp vẫn là mục cùng cấp hoặc sâu hơn
      let j = i + 1;
      while (j < lines.length && !lines[j].trim()) j++;
      const next = LIST_RE.exec(lines[j] ?? '');
      if (next && next[1].length >= indent && items.length) {
        i = j;
        continue;
      }
      break;
    }
    const m = LIST_RE.exec(line);
    if (m) {
      const ind = m[1].length;
      if (ind < indent) break;
      if (ind > indent && items.length) {
        const [sub, ni] = parseList(lines, i);
        items[items.length - 1].children.push(sub);
        i = ni;
        continue;
      }
      if (/\d/.test(m[2]) !== ordered) break;
      items.push({ text: m[3], children: [] });
      i++;
      continue;
    }
    // Dòng viết tiếp của mục trước (thụt vào)
    const lead = line.length - line.trimStart().length;
    if (lead > indent && items.length) {
      items[items.length - 1].text += ' ' + line.trim();
      i++;
      continue;
    }
    break;
  }
  return [{ type: 'list', ordered, start: ordered ? parseInt(first[2], 10) : 1, items }, i];
}

export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (line.startsWith('```')) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) buf.push(lines[i++]);
      out.push({ type: 'code', text: buf.join('\n') });
      i++;
      continue;
    }
    if (/^-{3,}\s*$/.test(line)) {
      out.push({ type: 'hr' });
      i++;
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      out.push({ type: 'h', level: h[1].length, text: h[2], id: slugify(h[2]) });
      i++;
      continue;
    }
    if (line.trimStart().startsWith('|')) {
      const head = cells(line);
      i += 2; // bỏ dòng phân cách |---|
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trimStart().startsWith('|')) rows.push(cells(lines[i++]));
      out.push({ type: 'table', head, rows });
      continue;
    }
    if (line.startsWith('>')) {
      const buf: string[] = [];
      while (i < lines.length && lines[i].startsWith('>')) buf.push(lines[i++].replace(/^>\s?/, ''));
      out.push({ type: 'quote', blocks: parseMarkdown(buf.join('\n')) });
      continue;
    }
    if (LIST_RE.test(line)) {
      const [list, ni] = parseList(lines, i);
      out.push(list);
      i = ni;
      continue;
    }
    const buf: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|>|\s*\|)/.test(lines[i]) && !LIST_RE.test(lines[i])) buf.push(lines[i++].trim());
    out.push({ type: 'p', text: buf.join(' ') });
  }
  return out;
}

/** Liên kết giữa các file .md trong repo → trang tương ứng trên web; file không có trang thì hiện chữ thường. */
export type LinkMap = Record<string, string>;

const INLINE = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*)|(\[[^\]]+\]\([^)]+\))/g;

function inline(text: string, links: LinkMap): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index! > last) out.push(text.slice(last, m.index));
    const t = m[0];
    const k = m.index;
    if (m[1]) out.push(<code key={k} className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[0.85em] text-slate-800">{t.slice(1, -1)}</code>);
    else if (m[2]) out.push(<strong key={k} className="font-semibold text-slate-900">{inline(t.slice(2, -2), links)}</strong>);
    else if (m[3]) out.push(<em key={k}>{inline(t.slice(1, -1), links)}</em>);
    else {
      const [, label, href] = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(t)!;
      const [file, hash] = href.split('#');
      const to = file ? links[file] : '';
      if (to !== undefined && (to || hash)) out.push(<Link key={k} to={`${to}${hash ? `#${slugify(decodeURIComponent(hash))}` : ''}`} className="font-medium text-brand-600 underline-offset-2 hover:underline">{inline(label, links)}</Link>);
      else out.push(<Fragment key={k}>{inline(label, links)}</Fragment>);
    }
    last = m.index! + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function renderBlock(b: Block, key: number, links: LinkMap): ReactNode {
  switch (b.type) {
    case 'h': {
      const cls = {
        1: 'text-2xl font-bold text-slate-900 sm:text-3xl',
        2: 'mt-10 border-b border-slate-200 pb-2 text-xl font-bold text-brand-800',
        3: 'mt-7 text-lg font-semibold text-slate-900',
        4: 'mt-5 font-semibold text-slate-900',
      }[b.level];
      const Tag = `h${b.level}` as 'h1';
      return <Tag key={key} id={b.id} className={`scroll-mt-24 ${cls}`}>{inline(b.text, links)}</Tag>;
    }
    case 'p':
      return <p key={key} className="mt-3 leading-relaxed text-slate-700">{inline(b.text, links)}</p>;
    case 'hr':
      return <hr key={key} className="my-8 border-slate-200" />;
    case 'code':
      return <pre key={key} className="mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-slate-900 p-4 font-mono text-xs leading-relaxed text-slate-100 sm:text-sm">{b.text}</pre>;
    case 'quote':
      return <div key={key} className="mt-4 rounded-lg border-l-4 border-amber-400 bg-amber-50 px-4 py-1 pb-3 text-sm">{b.blocks.map((x, i) => renderBlock(x, i, links))}</div>;
    case 'table':
      return (
        <div key={key} className="mt-4 overflow-x-auto rounded-lg border border-slate-200">
          <table className="min-w-full text-sm">
            <thead className="bg-brand-50 text-left text-brand-800">
              <tr>{b.head.map((c, i) => <th key={i} className="whitespace-nowrap px-3 py-2 font-semibold">{inline(c, links)}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {b.rows.map((r, i) => (
                <tr key={i} className="align-top">
                  {r.map((c, j) => <td key={j} className={`px-3 py-2 text-slate-700 ${c === '✓' ? 'text-center font-semibold text-emerald-600' : ''}`}>{inline(c, links)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'list': {
      const items = b.items.map((it, i) => (
        <li key={i} className="pl-1 leading-relaxed">
          {inline(it.text, links)}
          {it.children.map((c, j) => renderBlock(c, j, links))}
        </li>
      ));
      return b.ordered ? (
        <ol key={key} start={b.start} className="mt-2 list-decimal space-y-1.5 pl-6 text-slate-700 marker:font-semibold marker:text-brand-600">{items}</ol>
      ) : (
        <ul key={key} className="mt-2 list-disc space-y-1.5 pl-6 text-slate-700 marker:text-brand-400">{items}</ul>
      );
    }
  }
}

export function Markdown({ blocks, links = {} }: { blocks: Block[]; links?: LinkMap }) {
  return <div className="text-[15px]">{blocks.map((b, i) => renderBlock(b, i, links))}</div>;
}
