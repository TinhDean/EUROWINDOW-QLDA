import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import clsx from 'clsx';
import { Bookmark, FileSpreadsheet, Trash2, X } from 'lucide-react';
import { api, downloadFile, qs } from '../lib/api';
import { useProject } from '../lib/project';
import { useToast } from './Toast';
import { Badge, Button, Field, Modal, Spinner } from './ui';
import { PROGRESS, PROGRESS_ORDER } from '../lib/labels';
import type { BlockNode, Category } from '../lib/types';

/** Các tham số lọc chung của Dashboard / báo cáo (đồng bộ trên URL). */
export const REPORT_KEYS = ['blockId', 'floorId', 'workItemId', 'from', 'to'] as const;
export type ReportFilters = Record<(typeof REPORT_KEYS)[number], string>;

export function useReportFilters(): [ReportFilters, (patch: Partial<ReportFilters>) => void, () => void] {
  const [params, setParams] = useSearchParams();
  const f = Object.fromEntries(REPORT_KEYS.map((k) => [k, params.get(k) ?? ''])) as ReportFilters;
  const set = (patch: Partial<ReportFilters>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    if (patch.blockId !== undefined) next.delete('floorId');
    setParams(next);
  };
  return [f, set, () => setParams({})];
}

/** Thanh bộ lọc một hàng phía trên biểu đồ: Block, tầng, hạng mục, khoảng ngày. */
export function ReportFilterBar({ value, onChange, onClear }: { value: ReportFilters; onChange: (p: Partial<ReportFilters>) => void; onClear: () => void }) {
  const { projectId } = useProject();
  const treeQ = useQuery({ queryKey: ['tree', projectId], queryFn: () => api.get<{ tree: BlockNode[] }>(`/projects/${projectId}/tree`) });
  const wiQ = useQuery({ queryKey: ['categories', 'WORK_ITEM'], queryFn: () => api.get<{ items: Category[] }>('/categories', { type: 'WORK_ITEM' }) });
  const block = treeQ.data?.tree.find((b) => b.id === value.blockId);
  const active = REPORT_KEYS.filter((k) => value[k]).length;
  return (
    <div className="card mb-5 flex flex-wrap items-end gap-2 p-3">
      <Field label="Block" className="w-32">
        <select className="input py-1.5" value={value.blockId} onChange={(e) => onChange({ blockId: e.target.value })}>
          <option value="">Tất cả</option>
          {treeQ.data?.tree.map((b) => <option key={b.id} value={b.id}>Block {b.code}</option>)}
        </select>
      </Field>
      <Field label="Tầng" className="w-28">
        <select className="input py-1.5" value={value.floorId} disabled={!block} onChange={(e) => onChange({ floorId: e.target.value })}>
          <option value="">Tất cả</option>
          {block?.floors.map((f) => <option key={f.id} value={f.id}>{f.code}</option>)}
        </select>
      </Field>
      <Field label="Hạng mục" className="w-44">
        <select className="input py-1.5" value={value.workItemId} onChange={(e) => onChange({ workItemId: e.target.value })}>
          <option value="">Tất cả</option>
          {wiQ.data?.items.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
      </Field>
      <Field label="Từ ngày" className="w-36"><input type="date" className="input py-1.5" value={value.from} onChange={(e) => onChange({ from: e.target.value })} /></Field>
      <Field label="Đến ngày" className="w-36"><input type="date" className="input py-1.5" value={value.to} onChange={(e) => onChange({ to: e.target.value })} /></Field>
      {active > 0 && <Button variant="ghost" size="sm" icon={<X className="h-4 w-4" />} onClick={onClear}>Xoá lọc ({active})</Button>}
      <p className="w-full text-xs text-slate-500">Block / tầng / hạng mục áp cho vị trí, lỗi, nghiệm thu lắp đặt; khoảng ngày áp cho ngày phiếu, ngày phát hiện lỗi, ngày tạo hồ sơ.</p>
    </div>
  );
}

/** Xuất Excel đúng danh sách đang lọc (file tạo lúc tải, không lưu trên server). */
export function ExportButton({ path, params, label = 'Xuất Excel' }: { path: string; params?: Record<string, string>; label?: string }) {
  const { projectId, can } = useProject();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!can('REPORT_VIEW')) return null;
  const run = async () => {
    setBusy(true);
    try {
      const clean = Object.fromEntries(Object.entries(params ?? {}).filter(([k, v]) => v && k !== 'page'));
      await downloadFile(`/projects/${projectId}/exports/${path}.xlsx${qs(clean)}`);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant="secondary" size="sm" icon={<FileSpreadsheet className="h-4 w-4 text-emerald-700" />} loading={busy} onClick={run}>
      {label}
    </Button>
  );
}

/** Bộ lọc hay dùng của từng người (mục 11) — lưu chuỗi tham số lọc của trang hiện tại. */
export function SavedFilters({ page }: { page: string }) {
  const { projectId } = useProject();
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const key = ['saved-filters', projectId, page];
  const listQ = useQuery({ queryKey: key, queryFn: () => api.get<{ items: { id: string; name: string; query: string }[] }>(`/projects/${projectId}/saved-filters`, { page }) });
  const current = new URLSearchParams(params);
  ['page', 'tab'].forEach((k) => current.delete(k));
  const query = current.toString();
  const save = useMutation({
    mutationFn: () => api.post(`/projects/${projectId}/saved-filters`, { page, name, query }),
    onSuccess: () => {
      toast.success('Đã lưu bộ lọc');
      setName('');
      qc.invalidateQueries({ queryKey: key });
    },
    onError: toast.error,
  });
  const del = useMutation({ mutationFn: (id: string) => api.del(`/projects/${projectId}/saved-filters/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: key }) });
  const apply = (q: string) => {
    const next = new URLSearchParams(q);
    const tab = params.get('tab');
    if (tab) next.set('tab', tab);
    setParams(next);
    setOpen(false);
  };
  return (
    <>
      <Button variant="ghost" size="sm" icon={<Bookmark className="h-4 w-4" />} onClick={() => setOpen(true)}>
        Bộ lọc đã lưu{listQ.data?.items.length ? ` (${listQ.data.items.length})` : ''}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Bộ lọc hay dùng" size="sm">
        <div className="space-y-3 text-sm">
          {listQ.data?.items.length === 0 && <p className="text-slate-500">Chưa lưu bộ lọc nào cho trang này.</p>}
          <ul className="divide-y divide-slate-100">
            {listQ.data?.items.map((f) => (
              <li key={f.id} className="flex items-center gap-2 py-1.5">
                <button className="flex-1 text-left font-medium text-brand-700 hover:underline" onClick={() => apply(f.query)}>{f.name}</button>
                <button className="text-slate-400 hover:text-red-600" onClick={() => del.mutate(f.id)} aria-label="Xoá bộ lọc"><Trash2 className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
          <div className="border-t border-slate-200 pt-3">
            <div className="label">Lưu bộ lọc đang dùng</div>
            {query ? (
              <div className="flex gap-2">
                <input className="input" placeholder="Tên, ví dụ: Lỗi quá hạn Block 1" value={name} onChange={(e) => setName(e.target.value)} />
                <Button loading={save.isPending} disabled={!name.trim()} onClick={() => save.mutate()}>Lưu</Button>
              </div>
            ) : (
              <p className="text-xs text-slate-500">Chọn điều kiện lọc trên trang trước khi lưu.</p>
            )}
          </div>
        </div>
      </Modal>
    </>
  );
}

interface FloorGridData {
  floor: { id: string; code: string; name: string; blockCode: string };
  areas: { id: string; code: string; name: string; positions: { id: string; code: string; progress: string; openDefects: number; qualityStatus: string; productType: { code: string; workItem: { name: string } } }[] }[];
}

/** Ma trận vị trí theo tầng (mục 12): mỗi ô một vị trí, tô màu theo nhóm tiến độ, bấm để xem lịch sử công đoạn. */
export function FloorGridModal({ floorId, workItemId, onClose }: { floorId: string; workItemId?: string; onClose: () => void }) {
  const { projectId } = useProject();
  const q = useQuery({ queryKey: ['floor-grid', projectId, floorId, workItemId], queryFn: () => api.get<FloorGridData>(`/projects/${projectId}/reports/floor/${floorId}`, { workItemId }) });
  const d = q.data;
  return (
    <Modal open onClose={onClose} title={d ? `Ma trận vị trí — Block ${d.floor.blockCode} · ${d.floor.name}` : 'Ma trận vị trí'} size="xl">
      {q.isLoading && <Spinner />}
      {d && (
        <div className="space-y-2">
          {d.areas.map((a) => (
            <div key={a.id} className="flex items-start gap-3">
              <div className="w-14 shrink-0 pt-1.5 text-sm font-semibold text-slate-700">{a.code}</div>
              <div className="flex flex-wrap gap-1.5">
                {a.positions.length === 0 && <span className="pt-1.5 text-xs text-slate-400">—</span>}
                {a.positions.map((p) => (
                  <Link
                    key={p.id}
                    to={`/project/positions/${p.id}`}
                    title={`${p.code} · ${PROGRESS[p.progress].label}${p.openDefects ? ` · ${p.openDefects} lỗi mở` : ''}`}
                    className={clsx('relative flex h-10 w-[4.5rem] flex-col items-center justify-center rounded text-[11px] font-semibold text-white ring-offset-1 hover:ring-2 hover:ring-slate-400')}
                    style={{ background: PROGRESS[p.progress].color }}
                  >
                    <span className="drop-shadow-sm">{p.productType.code}</span>
                    <span className="text-[10px] font-normal opacity-90">{p.code.split('-').pop()}</span>
                    {p.openDefects > 0 && <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-white px-1 text-[10px] font-bold text-red-600 ring-1 ring-red-300">{p.openDefects}</span>}
                  </Link>
                ))}
              </div>
            </div>
          ))}
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-200 pt-3">
            {PROGRESS_ORDER.map((k) => (
              <li key={k} className="flex items-center gap-1.5 text-xs text-slate-600">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: PROGRESS[k].color }} />
                {PROGRESS[k].label}
              </li>
            ))}
            <li className="flex items-center gap-1.5 text-xs text-slate-600"><Badge tone="red">n</Badge> số lỗi đang mở</li>
          </ul>
        </div>
      )}
    </Modal>
  );
}
