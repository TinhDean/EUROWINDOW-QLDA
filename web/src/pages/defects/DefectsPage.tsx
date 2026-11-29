import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import clsx from 'clsx';
import { AlertTriangle, Ban, Plus, Printer, Search, X } from 'lucide-react';
import { api, qs, type Paged } from '../../lib/api';
import { useProject } from '../../lib/project';
import { Badge, Button, Card, EmptyState, ErrorBox, Modal, PageHeader, Pagination, Spinner, StatCard, StatusBadge } from '../../components/ui';
import { DefectFormModal, type DefectDefaults } from '../../components/DefectForm';
import { ExportButton, SavedFilters } from '../../components/reporting';
import { DEFECT_SOURCE, DEFECT_STATUS, SEVERITY_TONE, fmtDate } from '../../lib/labels';
import type { BlockNode, Category, DefectItem, Org, Position } from '../../lib/types';

const FILTERS = ['search', 'status', 'severityId', 'severityCode', 'typeId', 'source', 'blockId', 'floorId', 'workItemId', 'responsibleOrgId', 'assigneeId', 'overdue', 'blocking', 'open', 'roundId', 'positionId', 'from', 'to', 'sort'] as const;

export interface DefectStats {
  total: number;
  byStatus: Record<string, number>;
  open: number;
  inProgress: number;
  overdue: number;
  criticalOpen: number;
  blockingOpen: number;
  refixed: number;
  avgFixDays: number | null;
  bySeverity: Record<string, { total: number; open: number }>;
  byType: Record<string, { total: number; open: number }>;
  byWorkItem: Record<string, { total: number; open: number }>;
  byResponsible: Record<string, { total: number; open: number }>;
  byBlock: Record<string, { total: number; open: number }>;
  byFloor: Record<string, { total: number; open: number }>;
  trend: { week: string; opened: number; closed: number }[];
}

export function DefectsPage() {
  const { projectId, can } = useProject();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [searchText, setSearchText] = useState(params.get('search') ?? '');
  const [creating, setCreating] = useState<DefectDefaults | null>(null);
  const [picking, setPicking] = useState(false);
  const page = Number(params.get('page') ?? 1);
  const filters = useMemo(() => Object.fromEntries(FILTERS.map((k) => [k, params.get(k) ?? ''])) as Record<(typeof FILTERS)[number], string>, [params]);
  const active = FILTERS.filter((k) => k !== 'sort' && filters[k]).length;
  const setFilter = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    if (patch.blockId !== undefined) next.delete('floorId');
    next.delete('page');
    setParams(next);
  };

  const sevQ = useQuery({ queryKey: ['categories', 'DEFECT_SEVERITY'], queryFn: () => api.get<{ items: Category[] }>('/categories', { type: 'DEFECT_SEVERITY' }) });
  const typeQ = useQuery({ queryKey: ['categories', 'DEFECT_TYPE'], queryFn: () => api.get<{ items: Category[] }>('/categories', { type: 'DEFECT_TYPE' }) });
  const wiQ = useQuery({ queryKey: ['categories', 'WORK_ITEM'], queryFn: () => api.get<{ items: Category[] }>('/categories', { type: 'WORK_ITEM' }) });
  const orgQ = useQuery({ queryKey: ['organizations'], queryFn: () => api.get<{ items: Org[] }>('/organizations') });
  const memQ = useQuery({ queryKey: ['members', projectId], queryFn: () => api.get<{ items: { user: { id: string; fullName: string } }[] }>(`/projects/${projectId}/members`) });
  const treeQ = useQuery({ queryKey: ['tree', projectId], queryFn: () => api.get<{ tree: BlockNode[] }>(`/projects/${projectId}/tree`) });
  const statsQ = useQuery({ queryKey: ['stats', projectId, ''], queryFn: () => api.get<{ defects: DefectStats }>(`/projects/${projectId}/stats`) });
  const listQ = useQuery({
    queryKey: ['defects', projectId, filters, page],
    queryFn: () => api.get<Paged<DefectItem>>(`/projects/${projectId}/defects`, { ...filters, page, pageSize: 50 }),
    placeholderData: (p) => p,
  });
  const s = statsQ.data?.defects;
  const link = (p: Record<string, string>) => `/defects${qs(p)}`;
  const block = treeQ.data?.tree.find((b) => b.id === filters.blockId);
  const printUrl = (groupBy: string) => `/defects/print${qs({ ...filters, groupBy })}`;

  const select = (key: (typeof FILTERS)[number], label: string, options: { value: string; label: string }[], disabled = false) => (
    <select className="input py-1.5" value={filters[key]} onChange={(e) => setFilter({ [key]: e.target.value })} aria-label={label} disabled={disabled}>
      <option value="">{label}: tất cả</option>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );

  return (
    <div>
      <PageHeader
        title="Quản lý lỗi và khắc phục"
        subtitle="Mỗi lỗi gắn với một vị trí sản phẩm. Lỗi phát hiện và lỗi đã khắc phục được phân biệt rõ: Đã khắc phục chỉ đặt sau khi QA/QC kiểm tra lại đạt."
        actions={
          <>
            <SavedFilters page="defects" />
            <ExportButton path="defects" params={filters} />
            <Link to={printUrl('responsible')} target="_blank"><Button variant="secondary" size="sm" icon={<Printer className="h-4 w-4" />}>In theo đội</Button></Link>
            <Link to={printUrl('floor')} target="_blank"><Button variant="secondary" size="sm" icon={<Printer className="h-4 w-4" />}>In theo tầng</Button></Link>
            {can('DEFECT_CREATE') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setPicking(true)}>Ghi nhận lỗi</Button>}
          </>
        }
      />
      {s && (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
          <StatCard label="Tổng số lỗi" value={s.total} tone="slate" to={link({})} />
          <StatCard label="Mới phát sinh" value={s.byStatus.NEW} tone="red" to={link({ status: 'NEW' })} />
          <StatCard label="Đang xử lý" value={s.inProgress} tone="blue" hint="Đã báo cáo + Đang khắc phục" to={link({ status: 'REPORTED,IN_PROGRESS' })} />
          <StatCard label="Chờ kiểm tra lại" value={s.byStatus.AWAITING_RECHECK} tone="violet" to={link({ status: 'AWAITING_RECHECK' })} />
          <StatCard label="Đã khắc phục (chờ đóng)" value={s.byStatus.FIXED} tone="teal" to={link({ status: 'FIXED' })} />
          <StatCard label="Đã đóng" value={s.byStatus.CLOSED} tone="green" to={link({ status: 'CLOSED' })} />
          <StatCard label="Quá hạn" value={s.overdue} tone="red" to={link({ overdue: 'true' })} />
          <StatCard label="Nghiêm trọng đang mở" value={s.criticalOpen} tone="red" hint={`Thời gian khắc phục TB: ${s.avgFixDays ?? '—'} ngày`} to={link({ severityCode: 'CRITICAL', open: 'true' })} />
        </div>
      )}

      <Card bodyClassName="p-0">
        <div className="space-y-3 border-b border-slate-200 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <form className="relative min-w-[220px] flex-1" onSubmit={(e) => { e.preventDefault(); setFilter({ search: searchText.trim() }); }}>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="input pl-9" placeholder="Tìm mã lỗi, mã vị trí, mô tả (Enter)" value={searchText} onChange={(e) => setSearchText(e.target.value)} />
            </form>
            <select className="input w-44 py-1.5" value={filters.sort} onChange={(e) => setFilter({ sort: e.target.value })} aria-label="Sắp xếp">
              <option value="">Mới phát hiện trước</option>
              <option value="due">Hạn gần nhất trước</option>
              <option value="position">Theo vị trí (Block, tầng, phòng)</option>
            </select>
            {active > 0 && <Button variant="ghost" size="sm" icon={<X className="h-4 w-4" />} onClick={() => { setSearchText(''); setParams({}); }}>Xoá lọc ({active})</Button>}
          </div>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
            {select('status', 'Trạng thái', Object.entries(DEFECT_STATUS).map(([k, v]) => ({ value: k, label: v.label })))}
            {select('severityId', 'Mức độ', sevQ.data?.items.map((c) => ({ value: c.id, label: c.name })) ?? [])}
            {select('typeId', 'Loại lỗi', typeQ.data?.items.map((c) => ({ value: c.id, label: c.name })) ?? [])}
            {select('source', 'Nguồn', Object.entries(DEFECT_SOURCE).map(([k, v]) => ({ value: k, label: v.label })))}
            {select('blockId', 'Block', treeQ.data?.tree.map((b) => ({ value: b.id, label: `Block ${b.code}` })) ?? [])}
            {select('floorId', 'Tầng', block?.floors.map((f) => ({ value: f.id, label: f.code })) ?? [], !block)}
            {select('workItemId', 'Hạng mục', wiQ.data?.items.map((c) => ({ value: c.id, label: c.name })) ?? [])}
            {select('responsibleOrgId', 'Đơn vị', orgQ.data?.items.filter((o) => ['INSTALLATION_TEAM', 'SUPPLIER', 'GENERAL_CONTRACTOR', 'OTHER'].includes(o.type)).map((o) => ({ value: o.id, label: o.name })) ?? [])}
            {select('assigneeId', 'Người xử lý', memQ.data?.items.map((m) => ({ value: m.user.id, label: m.user.fullName })) ?? [])}
            <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={filters.overdue === 'true'} onChange={(e) => setFilter({ overdue: e.target.checked ? 'true' : '' })} /> Quá hạn</label>
            <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={filters.blocking === 'true'} onChange={(e) => setFilter({ blocking: e.target.checked ? 'true' : '' })} /> Chặn trình TVGS</label>
            <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={filters.open === 'true'} onChange={(e) => setFilter({ open: e.target.checked ? 'true' : '' })} /> Chỉ lỗi còn mở</label>
          </div>
        </div>

        {listQ.isLoading && <Spinner />}
        <div className="p-4 empty:hidden"><ErrorBox error={listQ.error} /></div>
        {listQ.data?.total === 0 && <EmptyState title="Không có lỗi phù hợp" description={active ? 'Thử bỏ bớt điều kiện lọc.' : 'Chưa ghi nhận lỗi nào.'} />}
        {!!listQ.data?.total && (
          <>
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>Mã lỗi</th>
                    <th>Vị trí</th>
                    <th>Mô tả</th>
                    <th>Mức độ</th>
                    <th>Trạng thái</th>
                    <th>Hạn</th>
                    <th>Đơn vị / người xử lý</th>
                    <th>Nguồn</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {listQ.data.items.map((d) => (
                    <tr key={d.id} className={clsx('cursor-pointer', d.overdue && 'bg-red-50/60')} onClick={() => navigate(`/defects/${d.id}`)}>
                      <td className="whitespace-nowrap font-semibold text-brand-700">
                        {d.code}
                        {d.blocksSubmission && d.status !== 'CLOSED' && d.status !== 'VOIDED' && <span title="Chặn trình tư vấn"><Ban className="ml-1 inline h-3.5 w-3.5 text-red-600" /></span>}
                      </td>
                      <td className="whitespace-nowrap font-mono text-xs">{d.position.code}</td>
                      <td className="min-w-[220px]">
                        {d.description}
                        <div className="text-xs text-slate-500">{[d.type?.name, d.locationNote].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td><Badge tone={SEVERITY_TONE[d.severity.code] ?? 'gray'}>{d.severity.name}</Badge></td>
                      <td className="whitespace-nowrap">
                        <StatusBadge map={DEFECT_STATUS} value={d.status} />
                        {d.fixCount > 0 && <span className="ml-1 text-xs text-amber-700">khắc phục lại {d.fixCount} lần</span>}
                      </td>
                      <td className={clsx('whitespace-nowrap', d.overdue ? 'font-semibold text-red-700' : 'text-slate-600')}>
                        {d.overdue && <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />}
                        {fmtDate(d.dueDate)}
                      </td>
                      <td className="text-slate-600">
                        {d.responsibleOrg?.name ?? d.responsibleText ?? '—'}
                        <div className="text-xs">{d.assignee?.fullName}</div>
                      </td>
                      <td><StatusBadge map={DEFECT_SOURCE} value={d.source} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={listQ.data.page} pageSize={listQ.data.pageSize} total={listQ.data.total} onChange={(p) => { const n = new URLSearchParams(params); n.set('page', String(p)); setParams(n); }} />
          </>
        )}
      </Card>
      {picking && <PositionPicker onClose={() => setPicking(false)} onPick={(d) => { setPicking(false); setCreating(d); }} />}
      {creating && <DefectFormModal defaults={creating} onClose={() => setCreating(null)} onCreated={(ids) => ids.length === 1 && navigate(`/defects/${ids[0]}`)} />}
    </div>
  );
}

/** Chọn một hoặc nhiều vị trí để ghi lỗi (nhiều vị trí = tạo hàng loạt, ví dụ lô vật tư nghi vấn). */
function PositionPicker({ onClose, onPick }: { onClose: () => void; onPick: (d: DefectDefaults) => void }) {
  const { projectId } = useProject();
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Position[]>([]);
  const q = useQuery({
    queryKey: ['positions', projectId, 'pick', search],
    queryFn: () => api.get<Paged<Position>>(`/projects/${projectId}/positions`, { search, pageSize: 100 }),
    enabled: search.trim().length >= 2,
  });
  const toggle = (p: Position) => setSelected((s) => (s.some((x) => x.id === p.id) ? s.filter((x) => x.id !== p.id) : [...s, p]));
  return (
    <Modal
      open
      onClose={onClose}
      title="Chọn vị trí có lỗi"
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Huỷ bỏ</Button>
          <Button disabled={!selected.length} onClick={() => onPick(selected.length === 1 ? { positionId: selected[0].id, positionLabel: selected[0].code } : { positionIds: selected.map((p) => p.id) })}>
            Tiếp tục ({selected.length} vị trí)
          </Button>
        </>
      }
    >
      <p className="mb-2 text-sm text-slate-600">Gõ mã vị trí (ví dụ BL1-T03-B2). Chọn nhiều vị trí để tạo lỗi hàng loạt — mỗi vị trí một lỗi riêng.</p>
      <input className="input mb-3" placeholder="Tìm mã vị trí (ít nhất 2 ký tự)" value={search} onChange={(e) => setSearch(e.target.value)} autoFocus />
      {selected.length > 0 && <div className="mb-2 flex flex-wrap gap-1">{selected.map((p) => <Badge key={p.id} tone="blue">{p.code}</Badge>)}</div>}
      {q.isLoading && <Spinner />}
      <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200">
        {q.data?.items.map((p) => (
          <li key={p.id}>
            <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-slate-50">
              <input type="checkbox" checked={selected.some((x) => x.id === p.id)} onChange={() => toggle(p)} />
              <span className="font-mono text-xs">{p.code}</span>
              <span className="text-xs text-slate-500">{p.productType.workItem.name}</span>
            </label>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
