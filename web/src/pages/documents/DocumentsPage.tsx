import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Plus, Search, X } from 'lucide-react';
import { api, qs, type Paged } from '../../lib/api';
import { useProject } from '../../lib/project';
import { Badge, Button, Card, EmptyState, ErrorBox, PageHeader, Pagination, Spinner, StatCard, StatusBadge } from '../../components/ui';
import { APPROVAL_GROUP, DOC_STATUS, fmtDate } from '../../lib/labels';
import type { BlockNode, Category, DocumentItem } from '../../lib/types';
import { DocumentFormModal } from './DocumentForm';
import { ExportButton, SavedFilters } from '../../components/reporting';

const FILTERS = ['search', 'typeId', 'status', 'approvalGroup', 'blockId', 'workItemId', 'overdue', 'effective', 'revising'] as const;

interface DocStats {
  total: number;
  byStatus: Record<string, number>;
  approvedA: number;
  approvedB: number;
  revising: number;
  overdue: number;
}

export function DocumentsPage() {
  const { projectId, project, can } = useProject();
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

  const typesQ = useQuery({ queryKey: ['categories', 'DOCUMENT_TYPE'], queryFn: () => api.get<{ items: Category[] }>('/categories', { type: 'DOCUMENT_TYPE' }) });
  const wiQ = useQuery({ queryKey: ['categories', 'WORK_ITEM'], queryFn: () => api.get<{ items: Category[] }>('/categories', { type: 'WORK_ITEM' }) });
  const treeQ = useQuery({ queryKey: ['tree', projectId], queryFn: () => api.get<{ tree: BlockNode[] }>(`/projects/${projectId}/tree`) });
  const statsQ = useQuery({ queryKey: ['stats', projectId, ''], queryFn: () => api.get<{ documents: DocStats }>(`/projects/${projectId}/stats`) });
  const listQ = useQuery({
    queryKey: ['documents', projectId, filters, page],
    queryFn: () => api.get<Paged<DocumentItem>>(`/projects/${projectId}/documents`, { ...filters, page, pageSize: 50 }),
    placeholderData: (p) => p,
  });

  const s = statsQ.data?.documents;
  const link = (p: Record<string, string>) => `/documents${qs(p)}`;

  return (
    <div>
      <PageHeader
        title="Hồ sơ"
        subtitle="Nguồn tài liệu đã duyệt duy nhất cho phân hệ nghiệm thu. Đã ký không đồng nghĩa với đã được phê duyệt. Chưa ký / Đã ký / Trình duyệt / Bị trả về đếm các hồ sơ chưa có bản hiệu lực."
        actions={
          <>
            <SavedFilters page="documents" />
            <ExportButton path="documents" params={filters} />
            {can('DOCUMENT_EDIT') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>Thêm hồ sơ</Button>}
          </>
        }
      />
      {s && (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-9">
          <StatCard label="Tổng số" value={s.total} tone="slate" to={link({})} />
          <StatCard label="Chưa ký" value={s.byStatus.UNSIGNED ?? 0} tone="gray" to={link({ status: 'UNSIGNED', effective: 'false' })} />
          <StatCard label="Đã ký" value={s.byStatus.SIGNED ?? 0} tone="violet" to={link({ status: 'SIGNED', effective: 'false' })} />
          <StatCard label="Đang trình duyệt" value={s.byStatus.SUBMITTED ?? 0} tone="blue" to={link({ status: 'SUBMITTED', effective: 'false' })} />
          <StatCard label="Đã ký duyệt (A)" value={s.approvedA} tone="green" to={link({ approvalGroup: 'APPROVED' })} />
          <StatCard label="Duyệt kèm ý kiến (B)" value={s.approvedB} tone="amber" to={link({ approvalGroup: 'APPROVED_WITH_COMMENTS' })} />
          <StatCard label="Bị trả về" value={s.byStatus.REJECTED ?? 0} tone="red" to={link({ status: 'REJECTED', effective: 'false' })} />
          <StatCard label="Đang lập revision mới" value={s.revising} tone="blue" hint="Đã có bản hiệu lực" to={link({ revising: 'true' })} />
          <StatCard
            label="Chờ ký / duyệt quá hạn"
            value={s.overdue}
            tone="red"
            hint={project?.signWaitDays || project?.approvalWaitDays ? `Ngưỡng: ký ${project?.signWaitDays ?? '—'} ngày, duyệt ${project?.approvalWaitDays ?? '—'} ngày` : 'Chưa cấu hình ngưỡng'}
            to={link({ overdue: 'true' })}
          />
        </div>
      )}

      <Card bodyClassName="p-0">
        <div className="space-y-3 border-b border-slate-200 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <form className="relative min-w-[220px] flex-1" onSubmit={(e) => { e.preventDefault(); setFilter({ search: searchText.trim() }); }}>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="input pl-9" placeholder="Tìm theo mã hoặc tên hồ sơ (Enter)" value={searchText} onChange={(e) => setSearchText(e.target.value)} />
            </form>
            {active > 0 && (
              <Button variant="ghost" size="sm" icon={<X className="h-4 w-4" />} onClick={() => { setSearchText(''); setParams({}); }}>
                Xoá lọc ({active})
              </Button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
            <select className="input py-1.5" value={filters.typeId} onChange={(e) => setFilter({ typeId: e.target.value })} aria-label="Loại hồ sơ">
              <option value="">Loại hồ sơ: tất cả</option>
              {typesQ.data?.items.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <select className="input py-1.5" value={filters.status} onChange={(e) => setFilter({ status: e.target.value, approvalGroup: '' })} aria-label="Trạng thái">
              <option value="">Trạng thái: tất cả</option>
              {Object.entries(DOC_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
            <select className="input py-1.5" value={filters.approvalGroup} onChange={(e) => setFilter({ approvalGroup: e.target.value, status: '' })} aria-label="Mã duyệt">
              <option value="">Mã duyệt: tất cả</option>
              <option value="APPROVED">Duyệt (A)</option>
              <option value="APPROVED_WITH_COMMENTS">Duyệt kèm ý kiến (B)</option>
            </select>
            <select className="input py-1.5" value={filters.blockId} onChange={(e) => setFilter({ blockId: e.target.value })} aria-label="Block">
              <option value="">Block: tất cả</option>
              {treeQ.data?.tree.map((b) => <option key={b.id} value={b.id}>Block {b.code}</option>)}
            </select>
            <select className="input py-1.5" value={filters.workItemId} onChange={(e) => setFilter({ workItemId: e.target.value })} aria-label="Hạng mục">
              <option value="">Hạng mục: tất cả</option>
              {wiQ.data?.items.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" checked={filters.overdue === 'true'} onChange={(e) => setFilter({ overdue: e.target.checked ? 'true' : '' })} />
              Chỉ hồ sơ quá hạn
            </label>
          </div>
        </div>

        {listQ.isLoading && <Spinner />}
        <div className="p-4 empty:hidden"><ErrorBox error={listQ.error} /></div>
        {listQ.data?.total === 0 && (
          <EmptyState title="Không có hồ sơ phù hợp" description={active ? 'Thử bỏ bớt điều kiện lọc.' : 'Thêm hồ sơ đầu tiên: bản vẽ thi công, biện pháp, hồ sơ vật liệu, CO/CQ...'} />
        )}
        {!!listQ.data?.total && (
          <>
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>Mã hồ sơ</th>
                    <th>Tên hồ sơ</th>
                    <th>Loại</th>
                    <th>Hạng mục</th>
                    <th>Rev. mới nhất</th>
                    <th>Trạng thái rev. mới nhất</th>
                    <th>Bản hiệu lực</th>
                    <th>Phụ trách</th>
                    <th>Cập nhật</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {listQ.data.items.map((d) => (
                    <tr key={d.id} className="cursor-pointer" onClick={() => navigate(`/documents/${d.id}`)}>
                      <td className="whitespace-nowrap font-semibold text-brand-700">{d.code}</td>
                      <td className="min-w-[200px]">{d.name}</td>
                      <td className="whitespace-nowrap text-slate-600">{d.type.name}</td>
                      <td className="whitespace-nowrap text-slate-600">{d.workItem?.name ?? '—'}</td>
                      <td className="font-mono text-xs">{d.latestRevision}</td>
                      <td className="whitespace-nowrap">
                        <StatusBadge map={DOC_STATUS} value={d.latestStatus} />
                        {d.overdue && (
                          <span className="ml-1.5 inline-flex items-center gap-0.5 text-xs font-medium text-red-600" title="Quá ngưỡng cảnh báo của dự án">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            {d.overdue === 'SIGN' ? 'Chờ ký lâu' : 'Chờ duyệt lâu'}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap">
                        {d.currentVersionId ? (
                          <span className="inline-flex items-center gap-1.5">
                            <span className="font-mono text-xs">Rev.{d.currentRevision}</span>
                            <StatusBadge map={APPROVAL_GROUP} value={d.currentGroup} />
                          </span>
                        ) : (
                          <Badge tone="gray">Chưa có</Badge>
                        )}
                      </td>
                      <td className="whitespace-nowrap text-slate-600">{d.owner?.fullName ?? '—'}</td>
                      <td className="whitespace-nowrap text-slate-600">{fmtDate(d.updatedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={listQ.data.page}
              pageSize={listQ.data.pageSize}
              total={listQ.data.total}
              onChange={(p) => { const n = new URLSearchParams(params); n.set('page', String(p)); setParams(n); }}
            />
          </>
        )}
      </Card>
      {creating && <DocumentFormModal onClose={() => setCreating(false)} onSaved={(id) => navigate(`/documents/${id}`)} />}
    </div>
  );
}
