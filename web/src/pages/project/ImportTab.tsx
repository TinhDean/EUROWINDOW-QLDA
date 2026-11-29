import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ClipboardPaste, Copy, Eraser, Plus, RotateCcw, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import { api, ApiError } from '../../lib/api';
import { useProject } from '../../lib/project';
import { useToast } from '../../components/Toast';
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorBox, Spinner } from '../../components/ui';
import { fmtDateTime } from '../../lib/labels';
import type { BlockNode, Category, ProductType } from '../../lib/types';

/**
 * Nhập danh sách vị trí TRỰC TIẾP TRÊN WEB (thay cho tải file Excel):
 *   gõ hoặc dán (Ctrl+V từ Excel) vào bảng → Kiểm tra → Xác nhận → có thể Hoàn tác.
 * Tầng / khu vực ghi được nhiều giá trị: tầng "1-10" hoặc "1,3,5"; khu vực "B1,B2,A1".
 */

const COLS = [
  { key: 'block', label: 'Block', required: true, width: 'w-16', placeholder: '1' },
  { key: 'floor', label: 'Tầng', required: true, width: 'w-20', placeholder: '1-5' },
  { key: 'area', label: 'Khu vực', required: true, width: 'w-24', placeholder: 'B1,B2' },
  { key: 'axis', label: 'Trục', width: 'w-16', placeholder: 'A-B' },
  { key: 'workItem', label: 'Hạng mục', required: true, width: 'w-40' },
  { key: 'product', label: 'Mã SP', required: true, width: 'w-20', placeholder: 'D1' },
  { key: 'quantity', label: 'SL', width: 'w-14', placeholder: '1' },
  { key: 'designSize', label: 'Kích thước TK', width: 'w-28', placeholder: '1200x2400' },
  { key: 'drawingRef', label: 'Bản vẽ', width: 'w-28' },
  { key: 'note', label: 'Ghi chú', width: 'w-36' },
  { key: 'seq', label: 'STT bắt đầu', width: 'w-16', advanced: true },
  { key: 'code', label: 'Mã vị trí riêng', width: 'w-36', advanced: true },
] as const;
type Key = (typeof COLS)[number]['key'];
type Row = Record<Key, string>;

const blankRow = (): Row => Object.fromEntries(COLS.map((c) => [c.key, ''])) as Row;

interface PreviewItem {
  rowNumber: number;
  status: 'VALID' | 'ERROR' | 'DUPLICATE';
  messages: string[];
  code?: string;
  block: string;
  floor: string;
  area: string;
  axis?: string;
  workItem: string;
  product: string;
}
interface Preview {
  totalRows: number;
  summary: { valid: number; error: number; duplicate: number; errorRows: number; newBlocks: string[]; newFloors: string[]; newAreas: string[]; newProductTypes: string[] };
  items: PreviewItem[];
}
interface ImportRow {
  id: string;
  fileName: string;
  totalRows: number;
  createdRows: number;
  errorRows: number;
  duplicateRows: number;
  status: 'COMPLETED' | 'UNDONE';
  createdAt: string;
  createdByName?: string;
  undoneAt?: string | null;
  undoneByName?: string;
}

const STATUS_BADGE = {
  VALID: <Badge tone="green">Hợp lệ</Badge>,
  ERROR: <Badge tone="red">Lỗi</Badge>,
  DUPLICATE: <Badge tone="amber">Trùng mã</Badge>,
};

/** Bản nháp giữ trong trình duyệt để lỡ tải lại trang không mất dữ liệu đang gõ. */
function useDraft(projectId: string) {
  const key = `position-entry:${projectId}`;
  const [rows, setRows] = useState<Row[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as Row[] | null;
      if (Array.isArray(saved) && saved.length) return saved.map((r) => ({ ...blankRow(), ...r }));
    } catch {
      /* bỏ qua */
    }
    return [blankRow(), blankRow(), blankRow()];
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(rows));
    } catch {
      /* bỏ qua */
    }
  }, [key, rows]);
  return [rows, setRows] as const;
}

export function ImportTab() {
  const { projectId, can } = useProject();
  const editable = can('PROJECT_STRUCTURE');
  const qc = useQueryClient();
  const toast = useToast();
  const [rows, setRows] = useDraft(projectId!);
  const [advanced, setAdvanced] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [show, setShow] = useState<'ALL' | 'VALID' | 'ERROR' | 'DUPLICATE'>('ALL');
  const [undo, setUndo] = useState<ImportRow | null>(null);
  const [clearing, setClearing] = useState(false);

  const importsQ = useQuery({ queryKey: ['imports', projectId], queryFn: () => api.get<{ items: ImportRow[] }>(`/projects/${projectId}/imports`) });
  const wiQ = useQuery({ queryKey: ['categories', 'WORK_ITEM'], queryFn: () => api.get<{ items: Category[] }>('/categories', { type: 'WORK_ITEM', active: true }) });
  const treeQ = useQuery({ queryKey: ['tree', projectId], queryFn: () => api.get<{ tree: BlockNode[] }>(`/projects/${projectId}/tree`) });
  const ptQ = useQuery({ queryKey: ['product-types', projectId], queryFn: () => api.get<{ items: ProductType[] }>(`/projects/${projectId}/product-types`) });

  // Gợi ý khi gõ: Block, khu vực, mã sản phẩm đã có trong dự án
  const hints = useMemo(() => {
    const tree = treeQ.data?.tree ?? [];
    return {
      block: [...new Set(tree.map((b) => b.code))],
      area: [...new Set(tree.flatMap((b) => b.floors.flatMap((f) => f.areas.map((a) => a.code))))].sort(),
      product: (ptQ.data?.items ?? []).map((p) => p.code),
    };
  }, [treeQ.data, ptQ.data]);
  /** Mã SP đã có → tự điền hạng mục của nó */
  const workItemOfProduct = useMemo(() => new Map((ptQ.data?.items ?? []).map((p) => [p.code.toUpperCase(), p.workItem.name])), [ptQ.data]);

  const filled = rows.filter((r) => Object.values(r).some((v) => v.trim() !== ''));
  const payload = () => filled.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.trim()])));
  const invalidateAll = () => ['imports', 'positions', 'tree', 'stats', 'product-types'].forEach((k) => qc.invalidateQueries({ queryKey: [k, projectId] }));

  const check = useMutation({
    mutationFn: () => api.post<Preview>(`/projects/${projectId}/imports/preview`, { rows: payload() }),
    onSuccess: (p) => {
      setPreview(p);
      setShow(p.summary.error + p.summary.duplicate > 0 ? 'ALL' : 'VALID');
    },
    onError: toast.error,
  });

  const commit = useMutation({
    mutationFn: () =>
      api.post<ImportRow>(`/projects/${projectId}/imports/commit`, {
        rows: payload(),
        codes: preview!.items.filter((i) => i.status === 'VALID').map((i) => i.code),
      }),
    onSuccess: (r) => {
      toast.success(`Đã tạo ${r.createdRows} vị trí`);
      setPreview(null);
      setRows([blankRow(), blankRow(), blankRow()]);
      invalidateAll();
    },
    onError: (e) => {
      // 409: dữ liệu đã đổi so với lúc kiểm tra (hoặc bấm xác nhận 2 lần) → kiểm tra lại
      if (e instanceof ApiError && e.status === 409) {
        setPreview(null);
        toast.error(e.message);
      } else toast.error(e);
    },
  });

  const undoM = useMutation({
    mutationFn: (id: string) => api.post<{ removed: number }>(`/projects/${projectId}/imports/${id}/undo`),
    onSuccess: (r) => {
      toast.success(`Đã hoàn tác, xoá ${r.removed} vị trí`);
      invalidateAll();
    },
    onError: toast.error,
    onSettled: () => setUndo(null),
  });

  // ── Thao tác trên bảng (mọi thay đổi xoá bản xem trước cũ để tránh xác nhận nhầm dữ liệu cũ)
  const update = (next: Row[]) => {
    setRows(next);
    setPreview(null);
  };
  const setCell = (i: number, key: Key, value: string) => {
    const next = rows.map((r, j) => (j === i ? { ...r, [key]: value } : r));
    if (key === 'product' && !next[i].workItem) next[i].workItem = workItemOfProduct.get(value.trim().toUpperCase()) ?? '';
    update(next);
  };
  const visible = COLS.filter((c) => advanced || !('advanced' in c));
  /** Dán khối ô từ Excel (cột cách nhau bằng Tab, dòng bằng xuống dòng) bắt đầu từ ô đang đứng. */
  const onPaste = (i: number, key: Key) => (e: React.ClipboardEvent<HTMLInputElement | HTMLSelectElement>) => {
    const text = e.clipboardData.getData('text/plain');
    if (!text.includes('\t') && !text.includes('\n')) return; // dán một ô: để trình duyệt tự xử lý
    e.preventDefault();
    const lines = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map((l) => l.split('\t'));
    const start = visible.findIndex((c) => c.key === key);
    const next = [...rows];
    lines.forEach((cells, di) => {
      const r = { ...(next[i + di] ?? blankRow()) };
      cells.forEach((v, dc) => {
        const col = visible[start + dc];
        if (col) r[col.key] = v.trim();
      });
      if (!r.workItem && r.product) r.workItem = workItemOfProduct.get(r.product.toUpperCase()) ?? '';
      next[i + di] = r;
    });
    update(next);
    toast.success(`Đã dán ${lines.length} dòng`);
  };

  const errorRows = new Map<number, string[]>();
  for (const it of preview?.items ?? []) if (it.status !== 'VALID') errorRows.set(it.rowNumber, [...(errorRows.get(it.rowNumber) ?? []), ...it.messages]);
  // Số dòng gửi lên server đếm theo các dòng có dữ liệu → đổi về chỉ số dòng trên bảng
  const rowNumberOf = new Map<number, number>();
  rows.forEach((r, i) => {
    if (Object.values(r).some((v) => v.trim() !== '')) rowNumberOf.set(i, rowNumberOf.size + 1);
  });

  const items = preview?.items.filter((i) => show === 'ALL' || i.status === show) ?? [];

  return (
    <div className="space-y-5">
      {editable && (
        <Card
          title="Thêm vị trí sản phẩm"
          actions={
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              <input type="checkbox" checked={advanced} onChange={(e) => setAdvanced(e.target.checked)} /> Cột nâng cao (STT, mã riêng)
            </label>
          }
          bodyClassName="p-0"
        >
          <div className="border-b border-slate-200 px-4 py-3 text-xs text-slate-600">
            Mỗi dòng là một nhóm vị trí giống nhau. <b>Tầng</b> ghi được khoảng <code className="rounded bg-slate-100 px-1">1-10</code> hoặc danh sách <code className="rounded bg-slate-100 px-1">1,3,5</code>;
            <b> Khu vực</b> ghi được <code className="rounded bg-slate-100 px-1">B1,B2,A1</code> — hệ thống tự trải ra từng vị trí. Block, tầng, khu vực, mã sản phẩm chưa có sẽ được tạo mới.
            <span className="ml-1 inline-flex items-center gap-1 text-slate-500"><ClipboardPaste className="h-3.5 w-3.5" /> Có thể chép nhiều ô từ Excel rồi dán (Ctrl+V) vào ô bắt đầu.</span>
          </div>
          <div className="overflow-x-auto">
            <table className="text-sm">
              <thead className="bg-slate-50 text-xs text-slate-600">
                <tr>
                  <th className="px-2 py-2 text-left font-medium">#</th>
                  {visible.map((c) => (
                    <th key={c.key} className="px-1 py-2 text-left font-medium">
                      {c.label}
                      {'required' in c && c.required && <span className="text-red-600"> *</span>}
                    </th>
                  ))}
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const errs = rowNumberOf.has(i) ? errorRows.get(rowNumberOf.get(i)!) : undefined;
                  return (
                    <tr key={i} className={clsx('border-t border-slate-100 align-top', errs && 'bg-red-50/60')} title={errs?.join('\n')}>
                      <td className="px-2 py-1.5 text-xs tabular-nums text-slate-400">{i + 1}</td>
                      {visible.map((c) => (
                        <td key={c.key} className="px-1 py-1">
                          {c.key === 'workItem' ? (
                            <select className={clsx('input py-1 text-sm', c.width)} value={r.workItem} onChange={(e) => setCell(i, 'workItem', e.target.value)} onPaste={onPaste(i, c.key)}>
                              <option value="">— Chọn —</option>
                              {wiQ.data?.items.map((w) => <option key={w.id} value={w.name}>{w.name}</option>)}
                              {r.workItem && !wiQ.data?.items.some((w) => w.name === r.workItem) && <option value={r.workItem}>{r.workItem}</option>}
                            </select>
                          ) : (
                            <input
                              className={clsx('input py-1 text-sm', c.width)}
                              value={r[c.key]}
                              placeholder={'placeholder' in c ? c.placeholder : undefined}
                              list={c.key in hints ? `hint-${c.key}` : undefined}
                              inputMode={c.key === 'quantity' || c.key === 'seq' ? 'numeric' : undefined}
                              onChange={(e) => setCell(i, c.key, e.target.value)}
                              onPaste={onPaste(i, c.key)}
                            />
                          )}
                        </td>
                      ))}
                      <td className="whitespace-nowrap px-1 py-1">
                        <button className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Nhân bản dòng" onClick={() => update([...rows.slice(0, i + 1), { ...r }, ...rows.slice(i + 1)])}>
                          <Copy className="h-4 w-4" />
                        </button>
                        <button className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600" title="Xoá dòng" onClick={() => update(rows.length > 1 ? rows.filter((_, j) => j !== i) : [blankRow()])}>
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {(Object.keys(hints) as (keyof typeof hints)[]).map((k) => (
              <datalist key={k} id={`hint-${k}`}>{hints[k].map((v) => <option key={v} value={v} />)}</datalist>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 px-4 py-3">
            <Button variant="secondary" size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => update([...rows, blankRow()])}>Thêm dòng</Button>
            <Button variant="secondary" size="sm" onClick={() => update([...rows, ...Array.from({ length: 10 }, blankRow)])}>+10 dòng</Button>
            <Button variant="ghost" size="sm" icon={<Eraser className="h-4 w-4" />} onClick={() => setClearing(true)}>Xoá hết</Button>
            <span className="ml-auto text-xs text-slate-500">{filled.length} dòng có dữ liệu</span>
            <Button loading={check.isPending} disabled={filled.length === 0} onClick={() => check.mutate()}>Kiểm tra</Button>
          </div>
        </Card>
      )}

      {preview && (
        <Card
          title="Kết quả kiểm tra"
          actions={
            <>
              <Button variant="secondary" size="sm" onClick={() => setPreview(null)}>Sửa lại</Button>
              <Button size="sm" loading={commit.isPending} disabled={preview.summary.valid === 0} onClick={() => commit.mutate()}>
                Xác nhận tạo {preview.summary.valid} vị trí
              </Button>
            </>
          }
          bodyClassName="p-0"
        >
          <div className="grid gap-3 border-b border-slate-200 p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Số dòng đã nhập" value={preview.totalRows} />
            <Stat label="Vị trí hợp lệ sẽ tạo" value={preview.summary.valid} tone="text-emerald-700" />
            <Stat label="Dòng lỗi (bỏ qua)" value={preview.summary.errorRows} tone="text-red-700" />
            <Stat label="Trùng mã (bỏ qua)" value={preview.summary.duplicate} tone="text-amber-700" />
            {(preview.summary.newBlocks.length > 0 || preview.summary.newFloors.length > 0 || preview.summary.newAreas.length > 0 || preview.summary.newProductTypes.length > 0) && (
              <div className="rounded-md bg-blue-50 p-3 text-xs text-blue-800 sm:col-span-2 lg:col-span-4">
                Sẽ tạo mới: {preview.summary.newBlocks.length} Block, {preview.summary.newFloors.length} tầng, {preview.summary.newAreas.length} khu vực, {preview.summary.newProductTypes.length} mã sản phẩm
                {preview.summary.newProductTypes.length > 0 && ` (${preview.summary.newProductTypes.slice(0, 15).join(', ')}${preview.summary.newProductTypes.length > 15 ? '...' : ''})`}
              </div>
            )}
          </div>
          <div className="flex gap-1 border-b border-slate-200 px-4 py-2">
            {(['ALL', 'VALID', 'ERROR', 'DUPLICATE'] as const).map((k) => (
              <Button key={k} size="sm" variant={show === k ? 'primary' : 'ghost'} onClick={() => setShow(k)}>
                {{ ALL: 'Tất cả', VALID: 'Hợp lệ', ERROR: 'Lỗi', DUPLICATE: 'Trùng mã' }[k]}
              </Button>
            ))}
          </div>
          <div className="max-h-[480px] overflow-auto">
            <table className="table-base">
              <thead className="sticky top-0">
                <tr>
                  <th>Dòng</th>
                  <th>Trạng thái</th>
                  <th>Mã vị trí</th>
                  <th>Block</th>
                  <th>Tầng</th>
                  <th>Khu vực</th>
                  <th>Trục</th>
                  <th>Hạng mục</th>
                  <th>Mã SP</th>
                  <th>Ghi chú kiểm tra</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.slice(0, 1000).map((i, idx) => (
                  <tr key={`${i.rowNumber}-${idx}`}>
                    <td className="tabular-nums text-slate-500">{i.rowNumber}</td>
                    <td>{STATUS_BADGE[i.status]}</td>
                    <td className="font-medium">{i.code ?? '—'}</td>
                    <td>{i.block}</td>
                    <td>{i.floor}</td>
                    <td>{i.area}</td>
                    <td>{i.axis ?? ''}</td>
                    <td className="whitespace-nowrap">{i.workItem}</td>
                    <td>{i.product}</td>
                    <td className="text-xs text-red-700">{i.messages.join('; ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {items.length > 1000 && <p className="p-3 text-xs text-slate-500">Hiển thị 1.000/{items.length} dòng đầu.</p>}
          </div>
        </Card>
      )}

      <Card title="Lịch sử thêm vị trí" bodyClassName="p-0">
        {importsQ.isLoading && <Spinner />}
        <ErrorBox error={importsQ.error} />
        {importsQ.data?.items.length === 0 && <EmptyState title="Chưa có lần thêm nào" />}
        {!!importsQ.data?.items.length && (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Thời điểm</th>
                  <th>Người thực hiện</th>
                  <th>Nội dung</th>
                  <th className="text-right">Số dòng</th>
                  <th className="text-right">Đã tạo</th>
                  <th className="text-right">Lỗi</th>
                  <th className="text-right">Trùng</th>
                  <th>Trạng thái</th>
                  {editable && <th />}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {importsQ.data.items.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap">{fmtDateTime(r.createdAt)}</td>
                    <td>{r.createdByName ?? '—'}</td>
                    <td className="max-w-[220px] truncate" title={r.fileName}>{r.fileName}</td>
                    <td className="text-right tabular-nums">{r.totalRows}</td>
                    <td className="text-right tabular-nums">
                      {r.status === 'COMPLETED' ? <Link className="text-brand-700 hover:underline" to={`/project?tab=positions&importId=${r.id}`}>{r.createdRows}</Link> : r.createdRows}
                    </td>
                    <td className="text-right tabular-nums">{r.errorRows}</td>
                    <td className="text-right tabular-nums">{r.duplicateRows}</td>
                    <td>
                      {r.status === 'COMPLETED' ? (
                        <Badge tone="green">Đã tạo</Badge>
                      ) : (
                        <span title={`${r.undoneByName ?? ''} ${fmtDateTime(r.undoneAt)}`}><Badge tone="gray">Đã hoàn tác</Badge></span>
                      )}
                    </td>
                    {editable && (
                      <td className="text-right">
                        {r.status === 'COMPLETED' && (
                          <Button variant="ghost" size="sm" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => setUndo(r)}>Hoàn tác</Button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <ConfirmDialog
        open={!!undo}
        title="Hoàn tác lần thêm vị trí"
        message={`Xoá ${undo?.createdRows} vị trí đã tạo ở lần "${undo?.fileName}"? Chỉ thực hiện được khi các vị trí chưa có dữ liệu nghiệm thu.`}
        danger
        confirmLabel="Hoàn tác"
        loading={undoM.isPending}
        onConfirm={() => undo && undoM.mutate(undo.id)}
        onClose={() => setUndo(null)}
      />
      <ConfirmDialog
        open={clearing}
        title="Xoá hết bảng nhập"
        message="Xoá mọi dòng đang gõ trong bảng? (Không ảnh hưởng vị trí đã tạo.)"
        danger
        confirmLabel="Xoá hết"
        onConfirm={() => {
          update([blankRow(), blankRow(), blankRow()]);
          setClearing(false);
        }}
        onClose={() => setClearing(false)}
      />
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div>
      <div className="text-xs text-slate-500">{label}</div>
      <div className={clsx('text-lg font-semibold tabular-nums', tone)}>{value}</div>
    </div>
  );
}
