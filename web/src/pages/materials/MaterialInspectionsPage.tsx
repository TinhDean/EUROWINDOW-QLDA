import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Search, Trash2, X } from 'lucide-react';
import { api, qs, type Paged } from '../../lib/api';
import { useProject } from '../../lib/project';
import { useToast } from '../../components/Toast';
import { Button, Card, EmptyState, ErrorBox, Field, Modal, PageHeader, Pagination, Spinner, StatCard, StatusBadge } from '../../components/ui';
import { MAT_INSPECTION_STATUS, MINUTES_SIGN_STATUS, SUPERVISOR_STATUS, fmtDate, fmtQty } from '../../lib/labels';
import type { BlockNode, Category, MaterialInspection, Org } from '../../lib/types';
import { ExportButton, SavedFilters } from '../../components/reporting';

const FILTERS = ['search', 'lotNo', 'supplierId', 'blockId', 'materialTypeId', 'inspectionStatus', 'signStatus', 'approvalStatus', 'from', 'to', 'quarantined', 'dispositionType'] as const;

export interface MaterialStats {
  total: number;
  byStatus: Record<string, number>;
  waiting: number;
  failedQty: number;
  byDisposition: Record<string, number>;
  quarantinedLots: number;
}

export function MaterialInspectionsPage() {
  const { projectId, can } = useProject();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [searchText, setSearchText] = useState(params.get('search') ?? '');
  const [creating, setCreating] = useState(false);
  const page = Number(params.get('page') ?? 1);
  const filters = useMemo(() => Object.fromEntries(FILTERS.map((k) => [k, params.get(k) ?? ''])) as Record<(typeof FILTERS)[number], string>, [params]);
  const active = FILTERS.filter((k) => filters[k]).length;
  const setFilter = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    next.delete('page');
    setParams(next);
  };

  const supQ = useQuery({ queryKey: ['organizations', 'SUPPLIER'], queryFn: () => api.get<{ items: Org[] }>('/organizations', { type: 'SUPPLIER' }) });
  const matQ = useQuery({ queryKey: ['categories', 'MATERIAL_TYPE'], queryFn: () => api.get<{ items: Category[] }>('/categories', { type: 'MATERIAL_TYPE' }) });
  const treeQ = useQuery({ queryKey: ['tree', projectId], queryFn: () => api.get<{ tree: BlockNode[] }>(`/projects/${projectId}/tree`) });
  const statsQ = useQuery({ queryKey: ['stats', projectId, ''], queryFn: () => api.get<{ materials: MaterialStats }>(`/projects/${projectId}/stats`) });
  const listQ = useQuery({
    queryKey: ['material-inspections', projectId, filters, page],
    queryFn: () => api.get<Paged<MaterialInspection>>(`/projects/${projectId}/material-inspections`, { ...filters, page, pageSize: 50 }),
    placeholderData: (p) => p,
  });
  const s = statsQ.data?.materials;
  const link = (p: Record<string, string>) => `/inspections/materials${qs(p)}`;

  return (
    <div>
      <PageHeader
        title="Nghiệm thu vật liệu đầu vào"
        subtitle="Kiểm tra vật tư nhập về trước khi đưa vào thi công. Chỉ lô Đạt (hoặc chấp nhận có điều kiện) và biên bản đã ký đủ mới được phép sử dụng."
        actions={
          <>
            <SavedFilters page="materials" />
            <ExportButton path="material-inspections" params={filters} />
            {can('INSPECTION_CREATE') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>Tạo phiếu</Button>}
          </>
        }
      />
      {s && (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
          <StatCard label="Tổng số phiếu" value={s.total} tone="slate" to={link({})} />
          <StatCard label="Đang chờ nghiệm thu" value={s.waiting} tone="blue" to={link({ inspectionStatus: 'NOT_INSPECTED,INSPECTING' })} />
          <StatCard label="Phiếu đạt" value={s.byStatus.PASSED ?? 0} tone="green" to={link({ inspectionStatus: 'PASSED' })} />
          <StatCard label="Đạt một phần" value={s.byStatus.PARTIAL ?? 0} tone="amber" to={link({ inspectionStatus: 'PARTIAL' })} />
          <StatCard label="Phiếu không đạt" value={s.byStatus.FAILED ?? 0} tone="red" to={link({ inspectionStatus: 'FAILED' })} />
          <StatCard label="Chờ bổ sung hồ sơ" value={s.byStatus.AWAITING_DOCS ?? 0} tone="violet" to={link({ inspectionStatus: 'AWAITING_DOCS' })} />
          <StatCard label="Lô đang cách ly" value={s.quarantinedLots} tone="red" to={link({ quarantined: 'true' })} />
          <StatCard
            label="SL không đạt chưa có hướng xử lý"
            value={fmtQty(s.byDisposition.NONE ?? 0)}
            tone="red"
            hint={`Trả ${fmtQty(s.byDisposition.RETURN ?? 0)} · Đổi ${fmtQty(s.byDisposition.EXCHANGE ?? 0)} · Cách ly ${fmtQty(s.byDisposition.QUARANTINE ?? 0)} · Có ĐK ${fmtQty(s.byDisposition.CONDITIONAL ?? 0)}`}
          />
        </div>
      )}

      <Card bodyClassName="p-0">
        <div className="space-y-3 border-b border-slate-200 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <form className="relative min-w-[220px] flex-1" onSubmit={(e) => { e.preventDefault(); setFilter({ search: searchText.trim() }); }}>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="input pl-9" placeholder="Tìm mã phiếu, số biên bản, phiếu giao hàng, mã vật tư, tên vật tư, mã lô (Enter)" value={searchText} onChange={(e) => setSearchText(e.target.value)} />
            </form>
            {active > 0 && (
              <Button variant="ghost" size="sm" icon={<X className="h-4 w-4" />} onClick={() => { setSearchText(''); setParams({}); }}>
                Xoá lọc ({active})
              </Button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
            <select className="input py-1.5" value={filters.supplierId} onChange={(e) => setFilter({ supplierId: e.target.value })} aria-label="Nhà cung cấp">
              <option value="">Nhà cung cấp: tất cả</option>
              {supQ.data?.items.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
            <select className="input py-1.5" value={filters.materialTypeId} onChange={(e) => setFilter({ materialTypeId: e.target.value })} aria-label="Loại vật tư">
              <option value="">Loại vật tư: tất cả</option>
              {matQ.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select className="input py-1.5" value={filters.blockId} onChange={(e) => setFilter({ blockId: e.target.value })} aria-label="Block">
              <option value="">Block: tất cả</option>
              {treeQ.data?.tree.map((b) => <option key={b.id} value={b.id}>Block {b.code}</option>)}
            </select>
            <select className="input py-1.5" value={filters.inspectionStatus} onChange={(e) => setFilter({ inspectionStatus: e.target.value })} aria-label="Trạng thái kiểm tra">
              <option value="">Kiểm tra: tất cả</option>
              {Object.entries(MAT_INSPECTION_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
            <select className="input py-1.5" value={filters.signStatus} onChange={(e) => setFilter({ signStatus: e.target.value })} aria-label="Trạng thái ký">
              <option value="">Biên bản: tất cả</option>
              {Object.entries(MINUTES_SIGN_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
            <select className="input py-1.5" value={filters.approvalStatus} onChange={(e) => setFilter({ approvalStatus: e.target.value })} aria-label="Trạng thái tư vấn">
              <option value="">Tư vấn: tất cả</option>
              {Object.entries(SUPERVISOR_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
            <input type="date" className="input py-1.5" value={filters.from} onChange={(e) => setFilter({ from: e.target.value })} aria-label="Từ ngày" title="Từ ngày" />
            <input type="date" className="input py-1.5" value={filters.to} onChange={(e) => setFilter({ to: e.target.value })} aria-label="Đến ngày" title="Đến ngày" />
          </div>
        </div>

        {listQ.isLoading && <Spinner />}
        <div className="p-4 empty:hidden"><ErrorBox error={listQ.error} /></div>
        {listQ.data?.total === 0 && <EmptyState title="Không có phiếu phù hợp" description={active ? 'Thử bỏ bớt điều kiện lọc.' : 'Tạo phiếu khi tiếp nhận vật tư từ nhà cung cấp.'} />}
        {!!listQ.data?.total && (
          <>
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>Mã phiếu</th>
                    <th>Ngày</th>
                    <th>Nhà cung cấp</th>
                    <th>Vật tư</th>
                    <th>Mã lô</th>
                    <th className="text-right">Giao / Đạt / Không đạt</th>
                    <th>Kiểm tra</th>
                    <th>Biên bản</th>
                    <th>Tư vấn</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {listQ.data.items.map((m) => {
                    const sum = (k: 'deliveredQty' | 'passedQty' | 'failedQty') => m.lines.reduce((a, l) => a + l[k], 0);
                    return (
                      <tr key={m.id} className="cursor-pointer" onClick={() => navigate(`/inspections/materials/${m.id}`)}>
                        <td className="whitespace-nowrap font-semibold text-brand-700">
                          {m.code}
                          <div className="text-xs font-normal text-slate-500">{m.minutesNo}</div>
                        </td>
                        <td className="whitespace-nowrap text-slate-600">{fmtDate(m.inspectionDate)}</td>
                        <td className="text-slate-600">{m.supplier?.name ?? '—'}</td>
                        <td className="min-w-[180px]">{m.lines.map((l) => l.materialName).join(', ') || '—'}</td>
                        <td className="font-mono text-xs text-slate-600">{m.lines.map((l) => l.lotNo).filter(Boolean).join(', ') || '—'}</td>
                        <td className="whitespace-nowrap text-right tabular-nums">
                          {fmtQty(sum('deliveredQty'))} / <span className="text-emerald-700">{fmtQty(sum('passedQty'))}</span> / <span className="text-red-700">{fmtQty(sum('failedQty'))}</span>
                        </td>
                        <td><StatusBadge map={MAT_INSPECTION_STATUS} value={m.inspectionStatus} /></td>
                        <td><StatusBadge map={MINUTES_SIGN_STATUS} value={m.signStatus} /></td>
                        <td><StatusBadge map={SUPERVISOR_STATUS} value={m.approvalStatus} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination page={listQ.data.page} pageSize={listQ.data.pageSize} total={listQ.data.total} onChange={(p) => { const n = new URLSearchParams(params); n.set('page', String(p)); setParams(n); }} />
          </>
        )}
      </Card>
      {creating && <CreateInspectionModal onClose={() => setCreating(false)} onCreated={(id) => navigate(`/inspections/materials/${id}`)} />}
    </div>
  );
}

interface LineDraft {
  materialTypeId: string;
  materialName: string;
  materialCode: string;
  specification: string;
  unitId: string;
  deliveredQty: string;
  lotNo: string;
}
const emptyLine = (): LineDraft => ({ materialTypeId: '', materialName: '', materialCode: '', specification: '', unitId: '', deliveredQty: '', lotNo: '' });

function CreateInspectionModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { projectId } = useProject();
  const qc = useQueryClient();
  const toast = useToast();
  const supQ = useQuery({ queryKey: ['organizations', 'SUPPLIER'], queryFn: () => api.get<{ items: Org[] }>('/organizations', { type: 'SUPPLIER' }) });
  const matQ = useQuery({ queryKey: ['categories', 'MATERIAL_TYPE'], queryFn: () => api.get<{ items: Category[] }>('/categories', { type: 'MATERIAL_TYPE', active: true }) });
  const unitQ = useQuery({ queryKey: ['categories', 'UNIT'], queryFn: () => api.get<{ items: Category[] }>('/categories', { type: 'UNIT', active: true }) });
  const treeQ = useQuery({ queryKey: ['tree', projectId], queryFn: () => api.get<{ tree: BlockNode[] }>(`/projects/${projectId}/tree`) });
  const [h, setH] = useState({ inspectionDate: new Date().toISOString().slice(0, 10), supplierId: '', deliveryNoteNo: '', blockId: '', minutesNo: '', supplierRep: '', supervisorRep: '', note: '' });
  const [lines, setLines] = useState<LineDraft[]>([emptyLine()]);
  const setLine = (i: number, k: keyof LineDraft, v: string) => setLines((s) => s.map((l, j) => (j === i ? { ...l, [k]: v } : l)));

  const save = useMutation({
    mutationFn: () =>
      api.post<{ id: string; code: string }>(`/projects/${projectId}/material-inspections`, {
        ...h,
        lines: lines.filter((l) => l.materialName.trim()).map((l) => ({ ...l, deliveredQty: Number(l.deliveredQty) })),
      }),
    onSuccess: (r) => {
      toast.success(`Đã tạo phiếu ${r.code}`);
      qc.invalidateQueries({ queryKey: ['material-inspections', projectId] });
      qc.invalidateQueries({ queryKey: ['stats', projectId] });
      onClose();
      onCreated(r.id);
    },
    onError: toast.error,
  });

  return (
    <Modal
      open
      onClose={onClose}
      title="Tạo phiếu nghiệm thu vật liệu"
      size="xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Huỷ bỏ</Button>
          <Button loading={save.isPending} onClick={() => save.mutate()}>Tạo phiếu</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Ngày nghiệm thu" required><input type="date" className="input" value={h.inspectionDate} onChange={(e) => setH({ ...h, inspectionDate: e.target.value })} /></Field>
          <Field label="Nhà cung cấp">
            <select className="input" value={h.supplierId} onChange={(e) => setH({ ...h, supplierId: e.target.value })}>
              <option value="">— Chọn —</option>
              {supQ.data?.items.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </Field>
          <Field label="Số phiếu giao hàng"><input className="input" value={h.deliveryNoteNo} onChange={(e) => setH({ ...h, deliveryNoteNo: e.target.value })} /></Field>
          <Field label="Block nhận vật tư">
            <select className="input" value={h.blockId} onChange={(e) => setH({ ...h, blockId: e.target.value })}>
              <option value="">— Toàn dự án —</option>
              {treeQ.data?.tree.map((b) => <option key={b.id} value={b.id}>Block {b.code}</option>)}
            </select>
          </Field>
          <Field label="Số biên bản" hint="Để trống: tự sinh"><input className="input" value={h.minutesNo} onChange={(e) => setH({ ...h, minutesNo: e.target.value })} /></Field>
          <Field label="Đại diện nhà cung cấp"><input className="input" value={h.supplierRep} onChange={(e) => setH({ ...h, supplierRep: e.target.value })} /></Field>
          <Field label="Tư vấn giám sát"><input className="input" value={h.supervisorRep} onChange={(e) => setH({ ...h, supervisorRep: e.target.value })} /></Field>
          <Field label="Ghi chú"><input className="input" value={h.note} onChange={(e) => setH({ ...h, note: e.target.value })} /></Field>
        </div>
        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="label mb-0">Dòng vật tư của đợt giao hàng (kết quả kiểm tra ghi sau khi tạo phiếu)</span>
            <Button variant="ghost" size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setLines((s) => [...s, emptyLine()])}>Thêm dòng</Button>
          </div>
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Loại vật tư</th>
                  <th>Tên vật tư *</th>
                  <th>Mã vật tư</th>
                  <th>Quy cách</th>
                  <th>ĐVT</th>
                  <th>SL giao *</th>
                  <th>Mã lô</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={i}>
                    <td className="min-w-[150px]">
                      <select className="input py-1.5" value={l.materialTypeId} onChange={(e) => setLine(i, 'materialTypeId', e.target.value)} aria-label="Loại vật tư">
                        <option value="">—</option>
                        {matQ.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    </td>
                    <td className="min-w-[180px]"><input className="input py-1.5" value={l.materialName} onChange={(e) => setLine(i, 'materialName', e.target.value)} aria-label="Tên vật tư" /></td>
                    <td className="min-w-[110px]"><input className="input py-1.5" value={l.materialCode} onChange={(e) => setLine(i, 'materialCode', e.target.value)} aria-label="Mã vật tư" /></td>
                    <td className="min-w-[150px]"><input className="input py-1.5" value={l.specification} onChange={(e) => setLine(i, 'specification', e.target.value)} placeholder="Kích thước, màu..." aria-label="Quy cách" /></td>
                    <td className="min-w-[90px]">
                      <select className="input py-1.5" value={l.unitId} onChange={(e) => setLine(i, 'unitId', e.target.value)} aria-label="Đơn vị tính">
                        <option value="">—</option>
                        {unitQ.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    </td>
                    <td className="min-w-[90px]"><input type="number" min={0} step="any" className="input py-1.5" value={l.deliveredQty} onChange={(e) => setLine(i, 'deliveredQty', e.target.value)} aria-label="Số lượng giao" /></td>
                    <td className="min-w-[120px]"><input className="input py-1.5 font-mono" value={l.lotNo} onChange={(e) => setLine(i, 'lotNo', e.target.value)} aria-label="Mã lô" /></td>
                    <td>
                      {lines.length > 1 && (
                        <button className="rounded p-1 text-slate-400 hover:text-red-600" onClick={() => setLines((s) => s.filter((_, j) => j !== i))} aria-label="Xoá dòng"><Trash2 className="h-4 w-4" /></button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </Modal>
  );
}
