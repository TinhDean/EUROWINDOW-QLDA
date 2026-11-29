import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Search, X } from 'lucide-react';
import { api, type Paged } from '../../lib/api';
import { useProject } from '../../lib/project';
import { useToast } from '../../components/Toast';
import { Badge, Button, Card, EmptyState, ErrorBox, Field, Modal, Pagination, Spinner, StatusBadge } from '../../components/ui';
import { CONSTRUCTION_STATUS, PROGRESS, QUALITY_STATUS, SIGN_STATUS, SITE_STATUS, progressLabel } from '../../lib/labels';
import { ExportButton, SavedFilters } from '../../components/reporting';
import type { BlockNode, Category, Position, ProductType } from '../../lib/types';

const FILTER_KEYS = ['search', 'blockId', 'floorId', 'areaId', 'productTypeId', 'workItemId', 'siteStatus', 'constructionStatus', 'qualityStatus', 'signStatus', 'completed', 'importId', 'progress'] as const;

export function PositionsTab() {
  const { projectId, can } = useProject();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [searchText, setSearchText] = useState(params.get('search') ?? '');
  const [adding, setAdding] = useState(false);
  const page = Number(params.get('page') ?? 1);

  const filters = useMemo(() => Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) ?? ''])) as Record<(typeof FILTER_KEYS)[number], string>, [params]);
  const setFilter = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k === 'blockId') {
      next.delete('floorId');
      next.delete('areaId');
    }
    if (k === 'floorId') next.delete('areaId');
    next.delete('page');
    setParams(next);
  };
  const clearFilters = () => setParams({ tab: 'positions' });
  const activeFilters = FILTER_KEYS.filter((k) => filters[k]).length;

  const treeQ = useQuery({ queryKey: ['tree', projectId], queryFn: () => api.get<{ tree: BlockNode[] }>(`/projects/${projectId}/tree`) });
  const ptQ = useQuery({ queryKey: ['product-types', projectId], queryFn: () => api.get<{ items: ProductType[] }>(`/projects/${projectId}/product-types`) });
  const wiQ = useQuery({ queryKey: ['categories', 'WORK_ITEM'], queryFn: () => api.get<{ items: Category[] }>('/categories', { type: 'WORK_ITEM' }) });
  const listQ = useQuery({
    queryKey: ['positions', projectId, filters, page],
    queryFn: () => api.get<Paged<Position>>(`/projects/${projectId}/positions`, { ...filters, page, pageSize: 50 }),
    placeholderData: (prev) => prev,
  });

  const tree = treeQ.data?.tree ?? [];
  const block = tree.find((b) => b.id === filters.blockId);
  const floor = block?.floors.find((f) => f.id === filters.floorId);

  const statusSelect = (key: string, label: string, map: Record<string, { label: string }>) => (
    <select className="input py-1.5" value={filters[key as keyof typeof filters]} onChange={(e) => setFilter(key, e.target.value)} aria-label={label}>
      <option value="">{label}: tất cả</option>
      {Object.entries(map).map(([k, v]) => (
        <option key={k} value={k}>
          {v.label}
        </option>
      ))}
    </select>
  );

  return (
    <Card bodyClassName="p-0">
      <div className="space-y-3 border-b border-slate-200 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <form
            className="relative min-w-[200px] flex-1"
            onSubmit={(e) => {
              e.preventDefault();
              setFilter('search', searchText.trim());
            }}
          >
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" placeholder="Tìm mã vị trí, mã sản phẩm, trục, ghi chú... (Enter)" value={searchText} onChange={(e) => setSearchText(e.target.value)} />
          </form>
          {activeFilters > 0 && (
            <Button variant="ghost" size="sm" icon={<X className="h-4 w-4" />} onClick={() => { setSearchText(''); clearFilters(); }}>
              Xoá lọc ({activeFilters})
            </Button>
          )}
          <SavedFilters page="positions" />
          <ExportButton path="positions" params={filters} />
          {can('PROJECT_STRUCTURE') && (
            <>
              <Button variant="secondary" onClick={() => navigate('/project?tab=import')}>Thêm hàng loạt</Button>
              <Button icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>
                Thêm vị trí
              </Button>
            </>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
          <select className="input py-1.5" value={filters.blockId} onChange={(e) => setFilter('blockId', e.target.value)} aria-label="Block">
            <option value="">Block: tất cả</option>
            {tree.map((b) => (
              <option key={b.id} value={b.id}>Block {b.code}</option>
            ))}
          </select>
          <select className="input py-1.5" value={filters.floorId} onChange={(e) => setFilter('floorId', e.target.value)} disabled={!block} aria-label="Tầng">
            <option value="">Tầng: tất cả</option>
            {block?.floors.map((f) => (
              <option key={f.id} value={f.id}>{f.code}</option>
            ))}
          </select>
          <select className="input py-1.5" value={filters.areaId} onChange={(e) => setFilter('areaId', e.target.value)} disabled={!floor} aria-label="Khu vực">
            <option value="">Khu vực: tất cả</option>
            {floor?.areas.map((a) => (
              <option key={a.id} value={a.id}>{a.code}</option>
            ))}
          </select>
          <select className="input py-1.5" value={filters.workItemId} onChange={(e) => setFilter('workItemId', e.target.value)} aria-label="Hạng mục">
            <option value="">Hạng mục: tất cả</option>
            {wiQ.data?.items.map((w) => (
              <option key={w.id} value={w.id}>{w.name}</option>
            ))}
          </select>
          <select className="input py-1.5" value={filters.productTypeId} onChange={(e) => setFilter('productTypeId', e.target.value)} aria-label="Mã sản phẩm">
            <option value="">Mã SP: tất cả</option>
            {ptQ.data?.items.map((p) => (
              <option key={p.id} value={p.id}>{p.code}</option>
            ))}
          </select>
          {statusSelect('siteStatus', 'Mặt bằng', SITE_STATUS)}
          {statusSelect('constructionStatus', 'Thi công', CONSTRUCTION_STATUS)}
          {statusSelect('qualityStatus', 'Chất lượng', QUALITY_STATUS)}
        </div>
        {(filters.completed || filters.importId || filters.signStatus || filters.progress) && (
          <div className="flex flex-wrap gap-2 text-xs">
            {filters.completed && <Badge tone="green">Chỉ vị trí Hoàn thành</Badge>}
            {filters.progress && PROGRESS[filters.progress] && <Badge tone={PROGRESS[filters.progress].tone}>Nhóm tiến độ: {PROGRESS[filters.progress].label}</Badge>}
            {filters.importId && <Badge tone="blue">Theo một lần thêm vị trí</Badge>}
            {filters.signStatus && <StatusBadge map={SIGN_STATUS} value={filters.signStatus} />}
          </div>
        )}
      </div>

      {listQ.isLoading && <Spinner />}
      <div className="p-4 empty:hidden">
        <ErrorBox error={listQ.error} />
      </div>
      {listQ.data && listQ.data.total === 0 && (
        <EmptyState title="Không có vị trí phù hợp" description={activeFilters ? 'Thử bỏ bớt điều kiện lọc.' : 'Thêm vị trí ở tab "Thêm hàng loạt" (gõ hoặc dán trực tiếp trên web).'} />
      )}
      {listQ.data && listQ.data.total > 0 && (
        <>
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Mã vị trí</th>
                  <th>Block / Tầng / Khu vực</th>
                  <th>Trục</th>
                  <th>Mã SP</th>
                  <th>Hạng mục</th>
                  <th>Mặt bằng</th>
                  <th>Thi công</th>
                  <th>Chất lượng</th>
                  <th>Biên bản</th>
                  <th>Tổng hợp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {listQ.data.items.map((p) => {
                  const prog = progressLabel(p);
                  return (
                    <tr key={p.id} className="cursor-pointer" onClick={() => navigate(`/project/positions/${p.id}`)}>
                      <td className="whitespace-nowrap font-semibold text-brand-700">{p.code}</td>
                      <td className="whitespace-nowrap text-slate-600">
                        {p.block.code} / {p.floor.code} / {p.area.code}
                      </td>
                      <td className="text-slate-600">{p.axis || '—'}</td>
                      <td className="font-medium">{p.productType.code}</td>
                      <td className="whitespace-nowrap text-slate-600">{p.productType.workItem.name}</td>
                      <td><StatusBadge map={SITE_STATUS} value={p.siteStatus} /></td>
                      <td><StatusBadge map={CONSTRUCTION_STATUS} value={p.constructionStatus} /></td>
                      <td><StatusBadge map={QUALITY_STATUS} value={p.qualityStatus} /></td>
                      <td><StatusBadge map={SIGN_STATUS} value={p.signStatus} /></td>
                      <td><Badge tone={prog.tone}>{prog.label}</Badge></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination
            page={listQ.data.page}
            pageSize={listQ.data.pageSize}
            total={listQ.data.total}
            onChange={(p) => {
              const next = new URLSearchParams(params);
              next.set('page', String(p));
              setParams(next);
            }}
          />
        </>
      )}
      {adding && <AddPositionModal tree={tree} productTypes={ptQ.data?.items ?? []} onClose={() => setAdding(false)} />}
    </Card>
  );
}

function AddPositionModal({ tree, productTypes, onClose }: { tree: BlockNode[]; productTypes: ProductType[]; onClose: () => void }) {
  const { projectId, project } = useProject();
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ blockId: '', floorId: '', areaId: '', productTypeId: '', axis: '', seq: '', code: '', designSize: '', drawingRef: '', note: '' });
  const block = tree.find((b) => b.id === f.blockId);
  const floor = block?.floors.find((x) => x.id === f.floorId);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((s) => ({ ...s, [k]: e.target.value }));

  const save = useMutation({
    mutationFn: () =>
      api.post<Position>(`/projects/${projectId}/positions`, {
        areaId: f.areaId,
        productTypeId: f.productTypeId,
        axis: f.axis,
        seq: f.seq ? Number(f.seq) : undefined,
        code: f.code,
        designSize: f.designSize,
        drawingRef: f.drawingRef,
        note: f.note,
      }),
    onSuccess: (p) => {
      toast.success(`Đã tạo vị trí ${p.code}`);
      qc.invalidateQueries({ queryKey: ['positions', projectId] });
      qc.invalidateQueries({ queryKey: ['tree', projectId] });
      qc.invalidateQueries({ queryKey: ['stats', projectId] });
      onClose();
    },
    onError: toast.error,
  });

  return (
    <Modal
      open
      onClose={onClose}
      title="Thêm vị trí sản phẩm"
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Huỷ bỏ</Button>
          <Button loading={save.isPending} disabled={!f.areaId || !f.productTypeId} onClick={() => save.mutate()}>Lưu</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Block" required>
          <select className="input" value={f.blockId} onChange={(e) => setF((s) => ({ ...s, blockId: e.target.value, floorId: '', areaId: '' }))}>
            <option value="">— Chọn —</option>
            {tree.map((b) => <option key={b.id} value={b.id}>{b.code}</option>)}
          </select>
        </Field>
        <Field label="Tầng" required>
          <select className="input" value={f.floorId} disabled={!block} onChange={(e) => setF((s) => ({ ...s, floorId: e.target.value, areaId: '' }))}>
            <option value="">— Chọn —</option>
            {block?.floors.map((x) => <option key={x.id} value={x.id}>{x.code}</option>)}
          </select>
        </Field>
        <Field label="Khu vực" required>
          <select className="input" value={f.areaId} disabled={!floor} onChange={set('areaId')}>
            <option value="">— Chọn —</option>
            {floor?.areas.map((a) => <option key={a.id} value={a.id}>{a.code}</option>)}
          </select>
        </Field>
        <Field label="Mã sản phẩm" required>
          <select className="input" value={f.productTypeId} onChange={set('productTypeId')}>
            <option value="">— Chọn —</option>
            {productTypes.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.workItem.name}</option>)}
          </select>
        </Field>
        <Field label="Trục">
          <input className="input" value={f.axis} onChange={set('axis')} />
        </Field>
        <Field label="Số thứ tự" hint="Để trống: tự đánh số tiếp">
          <input type="number" min={1} className="input" value={f.seq} onChange={set('seq')} />
        </Field>
        <Field label="Mã vị trí" hint={`Để trống: sinh theo quy tắc ${project?.positionCodeRule}`} className="sm:col-span-3">
          <input className="input" value={f.code} onChange={set('code')} />
        </Field>
        <Field label="Kích thước thiết kế" hint="Chỉ nhập khi có trong bản vẽ">
          <input className="input" value={f.designSize} onChange={set('designSize')} />
        </Field>
        <Field label="Bản vẽ tham chiếu" className="sm:col-span-2">
          <input className="input" value={f.drawingRef} onChange={set('drawingRef')} />
        </Field>
        <Field label="Ghi chú" className="sm:col-span-3">
          <input className="input" value={f.note} onChange={set('note')} />
        </Field>
      </div>
    </Modal>
  );
}
