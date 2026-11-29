import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';

/**
 * Biểu đồ nhẹ tự vẽ (HTML/CSS/SVG) — không dùng thư viện biểu đồ để trang tải nhanh.
 * Quy ước (theo hướng dẫn trực quan hoá): vạch mảnh, khe 2px giữa các phần, đầu vạch bo 4px,
 * luôn có chú thích kèm số, rê chuột hiện chi tiết; màu không bao giờ là cách duy nhất để đọc.
 */

export interface Segment {
  key: string;
  label: string;
  color: string;
  value: number;
  to?: string;
}

/** Thanh xếp chồng ngang cho một dòng (ví dụ một Block). */
export function StackedBar({ segments, total, height = 18 }: { segments: Segment[]; total?: number; height?: number }) {
  const sum = total ?? segments.reduce((s, x) => s + x.value, 0);
  const [hover, setHover] = useState<Segment | null>(null);
  if (sum === 0) return <div className="rounded bg-slate-100 text-center text-xs text-slate-400" style={{ height }}>—</div>;
  return (
    <div className="relative">
      <div className="flex gap-[2px] overflow-hidden rounded" style={{ height }} onMouseLeave={() => setHover(null)}>
        {segments
          .filter((s) => s.value > 0)
          .map((s) => {
            const bar = <div className="h-full first:rounded-l last:rounded-r" style={{ background: s.color, width: '100%' }} />;
            return (
              <div key={s.key} style={{ width: `${(s.value / sum) * 100}%`, minWidth: 3 }} onMouseEnter={() => setHover(s)} title={`${s.label}: ${s.value}`}>
                {s.to ? <Link to={s.to} className="block h-full">{bar}</Link> : bar}
              </div>
            );
          })}
      </div>
      {hover && (
        <div className="pointer-events-none absolute -top-8 left-0 z-10 whitespace-nowrap rounded bg-slate-900 px-2 py-1 text-xs text-white shadow">
          {hover.label}: <b>{hover.value}</b> ({Math.round((hover.value / sum) * 100)}%)
        </div>
      )}
    </div>
  );
}

/** Chú thích: ô màu + nhãn + số (bấm để mở danh sách tương ứng). */
export function Legend({ segments, showValues = true }: { segments: Segment[]; showValues?: boolean }) {
  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
      {segments.map((s) => {
        const inner = (
          <>
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: s.color }} />
            <span className="text-slate-700">{s.label}</span>
            {showValues && <span className="tabular-nums text-slate-500">{s.value.toLocaleString('vi-VN')}</span>}
          </>
        );
        return (
          <li key={s.key} className="text-xs">
            {s.to ? <Link to={s.to} className="flex items-center gap-1.5 hover:underline">{inner}</Link> : <span className="flex items-center gap-1.5">{inner}</span>}
          </li>
        );
      })}
    </ul>
  );
}

/** Danh sách thanh ngang có nhãn — so sánh độ lớn giữa các nhóm (lỗi theo hạng mục, loại...). */
export function BarList({ rows, color = '#257de0', unit = '', emptyText = 'Chưa có dữ liệu' }: { rows: { label: string; value: number; sub?: string; to?: string }[]; color?: string; unit?: string; emptyText?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (rows.length === 0) return <p className="text-xs text-slate-400">{emptyText}</p>;
  return (
    <ul className="space-y-2">
      {rows.map((r) => {
        const body = (
          <>
            <div className="flex justify-between gap-2 text-xs">
              <span className="truncate text-slate-700">{r.label}</span>
              <span className="shrink-0 tabular-nums text-slate-600">
                {r.value.toLocaleString('vi-VN')}
                {unit}
                {r.sub && <span className="text-slate-400"> · {r.sub}</span>}
              </span>
            </div>
            <div className="mt-1 h-2 rounded bg-slate-100">
              <div className="h-2 rounded" style={{ width: `${(r.value / max) * 100}%`, background: color }} />
            </div>
          </>
        );
        return <li key={r.label}>{r.to ? <Link to={r.to} className="block hover:opacity-80">{body}</Link> : body}</li>;
      })}
    </ul>
  );
}

/** Cột nhóm theo tuần cho 2 chuỗi (mở / đóng) — một trục, có chú thích và rê chuột. */
export function WeeklyBars({ data, series }: { data: Record<string, number | string>[]; series: { key: string; label: string; color: string }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.flatMap((d) => series.map((s) => Number(d[s.key]) || 0)));
  const H = 120;
  return (
    <div>
      <div className="relative flex items-end gap-3 border-b border-slate-200" style={{ height: H + 8 }} onMouseLeave={() => setHover(null)}>
        {[0.5, 1].map((t) => (
          <div key={t} className="pointer-events-none absolute left-0 right-0 border-t border-dashed border-slate-100" style={{ bottom: H * t }}>
            <span className="absolute -top-2 left-0 bg-white pr-1 text-[10px] text-slate-400">{Math.round(max * t)}</span>
          </div>
        ))}
        {data.map((d, i) => (
          <div key={i} className={clsx('relative flex flex-1 items-end justify-center gap-[2px] rounded-t', hover === i && 'bg-slate-50')} style={{ height: H }} onMouseEnter={() => setHover(i)}>
            {series.map((s) => {
              const v = Number(d[s.key]) || 0;
              return <div key={s.key} className="w-2.5 rounded-t" style={{ height: v ? Math.max(3, (v / max) * H) : 0, background: s.color }} />;
            })}
            {hover === i && (
              <div className="pointer-events-none absolute -top-12 z-10 whitespace-nowrap rounded bg-slate-900 px-2 py-1 text-xs text-white shadow">
                Tuần {String(d.week).slice(5)}: {series.map((s) => `${s.label} ${d[s.key]}`).join(' · ')}
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-3">
        {data.map((d, i) => (
          <div key={i} className="flex-1 text-center text-[10px] text-slate-500">{String(d.week).slice(8, 10)}/{String(d.week).slice(5, 7)}</div>
        ))}
      </div>
      <Legend segments={series.map((s) => ({ ...s, value: data.reduce((a, d) => a + (Number(d[s.key]) || 0), 0) }))} />
    </div>
  );
}

/** Tỷ lệ đạt (một con số chính + thanh đạt/không đạt). */
export function RateTile({ title, pass, fail, hint, to }: { title: string; pass: number; fail: number; hint?: ReactNode; to?: string }) {
  const total = pass + fail;
  const rate = total ? Math.round((pass / total) * 1000) / 10 : null;
  const body = (
    <div className="card h-full p-4">
      <div className="text-xs font-medium text-slate-500">{title}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{rate == null ? '—' : `${rate}%`}</div>
      <div className="mt-2 flex h-2 gap-[2px] overflow-hidden rounded bg-slate-100">
        {pass > 0 && <div style={{ width: `${(pass / Math.max(1, total)) * 100}%`, background: '#0aac23' }} />}
        {fail > 0 && <div style={{ width: `${(fail / Math.max(1, total)) * 100}%`, background: '#dc3c3d' }} />}
      </div>
      <div className="mt-1.5 text-xs text-slate-500">
        Đạt {pass} · Không đạt {fail}
        {hint && <> · {hint}</>}
      </div>
    </div>
  );
  return to ? <Link to={to}>{body}</Link> : body;
}
