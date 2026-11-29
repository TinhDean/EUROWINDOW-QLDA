import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Search, X } from 'lucide-react';
import clsx from 'clsx';
import { api, ApiError, qs, type Paged } from '../../lib/api';
import { useProject } from '../../lib/project';
import { useToast } from '../../components/Toast';
import { Badge, Button, Card, EmptyState, ErrorBox, Field, MissingList, Modal, PageHeader, Pagination, Spinner, StatCard, StatusBadge } from '../../components/ui';
import { MINUTES_SIGN_STATUS, QUALITY_STATUS, ROUND_RESULT, STAGE, fmtDate } from '../../lib/labels';
import type { BlockNode, Category, InstallationInspection, Org } from '../../lib/types';
import { ExportButton, SavedFilters } from '../../components/reporting';

const FILTERS = ['search', 'stage', 'workItemId', 'blockId', 'signStatus', 'roundResult', 'teamId', 'from', 'to'] as const;

export interface InstallationStats {
  inspections: number;
  openRounds: number;
  firstPass: { pass: number; fail: number; total: number; rate: number | null };
}

export function InstallationInspectionsPage() {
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
  const wiQ = useQuery({ queryKey: ['categories', 'WORK_ITEM'], queryFn: () => api.get<{ items: Category[] }>('/categories', { type: 'WORK_ITEM' }) });
  const treeQ = useQuery({ queryKey: ['tree', projectId], queryFn: () => api.get<{ tree: BlockNode[] }>(`/projects/${projectId}/tree`) });
  const teamsQ = useQuery({ queryKey: ['organizations', 'INSTALLATION_TEAM'], queryFn: () => api.get<{ items: Org[] }>('/organizations', { type: 'INSTALLATION_TEAM' }) });
  const statsQ = useQuery({ queryKey: ['stats', projectId, ''], queryFn: () => api.get<{ installation: InstallationStats; quality: Record<string, number> }>(`/projects/${projectId}/stats`) });
  const listQ = useQuery({
    queryKey: ['installation-inspections', projectId, filters, page],
    queryFn: () => api.get<Paged<InstallationInspection>>(`/projects/${projectId}/installation-inspections`, { ...filters, page, pageSize: 50 }),
    placeholderData: (p) => p,
  });
  const s = statsQ.data;
  const pos = (k: string) => `/project${qs({ tab: 'positions', qualityStatus: k })}`;

  return (
    <div>
      <PageHeader
        title="Nghiệm thu lắp đặt"
        subtitle="Mỗi phiếu ứng với một công đoạn và một hoặc nhiều vị trí. Mỗi lần kiểm tra là một bản ghi riêng; kiểm tra lại không ghi đè lần trước."
        actions={
          <>
            <SavedFilters page="installation" />
            <ExportButton path="installation-inspections" params={filters} />
            {can('INSPECTION_CREATE') && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>Tạo phiếu</Button>}
          </>
        }
      />
      {s && (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-7">
          <StatCard label="Tổng số phiếu" value={s.installation.inspections} tone="slate" />
          <StatCard label="Lần kiểm tra đang mở" value={s.installation.openRounds} tone="blue" to={`/inspections/installation?roundResult=PENDING`} />
          <StatCard label="Chờ nghiệm thu nội bộ" value={s.quality.AWAITING_INTERNAL ?? 0} tone="amber" to={pos('AWAITING_INTERNAL')} />
          <StatCard label="Không đạt – cần khắc phục" value={s.quality.FAILED_NEEDS_FIX ?? 0} tone="red" to={pos('FAILED_NEEDS_FIX')} />
          <StatCard label="Chờ kiểm tra lại" value={s.quality.FIXED_AWAITING_RECHECK ?? 0} tone="amber" to={pos('FIXED_AWAITING_RECHECK')} />
          <StatCard label="Đã trình TVGS" value={s.quality.SUBMITTED_TO_SUPERVISOR ?? 0} tone="blue" to={pos('SUBMITTED_TO_SUPERVISOR')} />
          <StatCard
            label="Tỷ lệ đạt lần đầu (NT nội bộ)"
            value={s.installation.firstPass.rate == null ? '—' : `${s.installation.firstPass.rate}%`}
            tone="green"
            hint={`${s.installation.firstPass.pass}/${s.installation.firstPass.total} vị trí đạt ngay lần 1`}
          />
        </div>
      )}
      <Card bodyClassName="p-0">
        <div className="space-y-3 border-b border-slate-200 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <form className="relative min-w-[220px] flex-1" onSubmit={(e) => { e.preventDefault(); setFilter({ search: searchText.trim() }); }}>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="input pl-9" placeholder="Tìm mã phiếu, số biên bản, mã vị trí (Enter)" value={searchText} onChange={(e) => setSearchText(e.target.value)} />
            </form>
            {active > 0 && <Button variant="ghost" size="sm" icon={<X className="h-4 w-4" />} onClick={() => { setSearchText(''); setParams({}); }}>Xoá lọc ({active})</Button>}
          </div>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
            <select className="input py-1.5" value={filters.stage} onChange={(e) => setFilter({ stage: e.target.value })} aria-label="Công đoạn">
              <option value="">Công đoạn: tất cả</option>
              {Object.entries(STAGE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
            <select className="input py-1.5" value={filters.workItemId} onChange={(e) => setFilter({ workItemId: e.target.value })} aria-label="Hạng mục">
              <option value="">Hạng mục: tất cả</option>
              {wiQ.data?.items.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
            <select className="input py-1.5" value={filters.blockId} onChange={(e) => setFilter({ blockId: e.target.value })} aria-label="Block">
              <option value="">Block: tất cả</option>
              {treeQ.data?.tree.map((b) => <option key={b.id} value={b.id}>Block {b.code}</option>)}
            </select>
            <select className="input py-1.5" value={filters.roundResult} onChange={(e) => setFilter({ roundResult: e.target.value })} aria-label="Kết quả lần kiểm tra">
              <option value="">Có lần kiểm tra: tất cả</option>
              {Object.entries(ROUND_RESULT).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
            <select className="input py-1.5" value={filters.signStatus} onChange={(e) => setFilter({ signStatus: e.target.value })} aria-label="Biên bản">
              <option value="">Biên bản: tất cả</option>
              {Object.entries(MINUTES_SIGN_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
            <select className="input py-1.5" value={filters.teamId} onChange={(e) => setFilter({ teamId: e.target.value })} aria-label="Đội thi công">
              <option value="">Đội thi công: tất cả</option>
              {teamsQ.data?.items.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <input type="date" className="input py-1.5" value={filters.from} onChange={(e) => setFilter({ from: e.target.value })} title="Từ ngày" aria-label="Từ ngày" />
            <input type="date" className="input py-1.5" value={filters.to} onChange={(e) => setFilter({ to: e.target.value })} title="Đến ngày" aria-label="Đến ngày" />
          </div>
        </div>
        {listQ.isLoading && <Spinner />}
        <div className="p-4 empty:hidden"><ErrorBox error={listQ.error} /></div>
        {listQ.data?.total === 0 && <EmptyState title="Không có phiếu phù hợp" description={active ? 'Thử bỏ bớt điều kiện lọc.' : 'Tạo phiếu cho một công đoạn khi vị trí đủ điều kiện.'} />}
        {!!listQ.data?.total && (
          <>
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>Mã phiếu</th>
                    <th>Công đoạn</th>
                    <th>Hạng mục</th>
                    <th>Ngày kiểm tra</th>
                    <th>Vị trí</th>
                    <th>Kết quả lần mới nhất</th>
                    <th>Biên bản</th>
                    <th>Đội thi công</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {listQ.data.items.map((m) => {
                    const latest = new Map<string, InstallationInspection['rounds'][number]>();
                    for (const r of m.rounds) latest.set(r.positionId, r);
                    const counts = { PASS: 0, FAIL: 0, PENDING: 0 };
                    for (const r of latest.values()) counts[r.result]++;
                    return (
                      <tr key={m.id} className="cursor-pointer" onClick={() => navigate(`/inspections/installation/${m.id}`)}>
                        <td className="whitespace-nowrap font-semibold text-brand-700">{m.code}<div className="text-xs font-normal text-slate-500">{m.minutesNo}</div></td>
                        <td><StatusBadge map={STAGE} value={m.stage} /></td>
                        <td className="whitespace-nowrap text-slate-600">{m.workItem.name}</td>
                        <td className="whitespace-nowrap text-slate-600">{fmtDate(m.inspectionDate)}</td>
                        <td className="max-w-[260px] truncate font-mono text-xs" title={[...latest.values()].map((r) => r.position.code).join(', ')}>
                          {latest.size} · {[...latest.values()].slice(0, 3).map((r) => r.position.code).join(', ')}{latest.size > 3 ? '…' : ''}
                        </td>
                        <td className="whitespace-nowrap text-xs">
                          {counts.PASS > 0 && <Badge tone="green">{counts.PASS} đạt</Badge>} {counts.FAIL > 0 && <Badge tone="red">{counts.FAIL} không đạt</Badge>} {counts.PENDING > 0 && <Badge tone="blue">{counts.PENDING} đang kiểm</Badge>}
                        </td>
                        <td><StatusBadge map={MINUTES_SIGN_STATUS} value={m.signStatus} /></td>
                        <td className="text-slate-600">{m.team?.name ?? '—'}</td>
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
      {creating && <CreateModal onClose={() => setCreating(false)} onCreated={(id) => navigate(`/inspections/installation/${id}`)} />}
    </div>
  );
}

interface Eligible {
  id: string;
  code: string;
  constructionStatus: string;
  qualityStatus: string;
  block: { code: string };
  floor: { code: string };
  area: { code: string };
  productType: { code: string };
  reason: string | null;
}

function CreateModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { projectId } = useProject();
  const qc = useQueryClient();
  const toast = useToast();
  const wiQ = useQuery({ queryKey: ['categories', 'WORK_ITEM'], queryFn: () => api.get<{ items: Category[] }>('/categories', { type: 'WORK_ITEM', active: true }) });
  const wtQ = useQuery({ queryKey: ['categories', 'WORK_TYPE'], queryFn: () => api.get<{ items: Category[] }>('/categories', { type: 'WORK_TYPE', active: true }) });
  const teamsQ = useQuery({ queryKey: ['organizations', 'INSTALLATION_TEAM'], queryFn: () => api.get<{ items: Org[] }>('/organizations', { type: 'INSTALLATION_TEAM' }) });
  const treeQ = useQuery({ queryKey: ['tree', projectId], queryFn: () => api.get<{ tree: BlockNode[] }>(`/projects/${projectId}/tree`) });
  const [f, setF] = useState({ stage: 'INTERNAL', workItemId: '', blockId: '', floorId: '', drawingVersionId: '', methodVersionId: '', workTypeId: '', teamId: '', inspectionDate: new Date().toISOString().slice(0, 10), constructionDate: '', note: '' });
  const [selected, setSelected] = useState<string[]>([]);
  const [err, setErr] = useState<ApiError | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((s) => ({ ...s, [k]: e.target.value, ...(k === 'blockId' ? { floorId: '' } : {}) }));
  const block = treeQ.data?.tree.find((b) => b.id === f.blockId);

  const tplQ = useQuery({
    queryKey: ['checklist-templates', projectId, 'pick', f.stage, f.workItemId],
    queryFn: () => api.get<{ items: { id: string; name: string; version: number; items: unknown[] }[] }>(`/projects/${projectId}/checklist-templates`, { stage: f.stage, workItemId: f.workItemId }),
    enabled: !!f.workItemId,
  });
  const docsQ = useQuery({
    queryKey: ['approved-versions', projectId, 'SD,MS'],
    queryFn: () => api.get<{ items: { id: string; revision: string; approvalGroup: string; approvalComments?: string | null; document: { code: string; name: string; type: { name: string; code: string } } }[] }>(`/projects/${projectId}/approved-versions`, { typeCodes: 'SD,MS' }),
  });
  const eligQ = useQuery({
    queryKey: ['installation-eligible', projectId, f.stage, f.workItemId, f.blockId, f.floorId],
    queryFn: () => api.get<{ items: Eligible[] }>(`/projects/${projectId}/installation-eligible-positions`, { stage: f.stage, workItemId: f.workItemId, blockId: f.blockId, floorId: f.floorId }),
    enabled: !!f.workItemId,
  });
  const eligible = eligQ.data?.items ?? [];
  const okIds = eligible.filter((p) => !p.reason).map((p) => p.id);
  const drawings = docsQ.data?.items.filter((v) => v.document.type.code === 'SD') ?? [];
  const methods = docsQ.data?.items.filter((v) => v.document.type.code === 'MS') ?? [];
  const tpl = tplQ.data?.items[0];

  const save = useMutation({
    mutationFn: () => api.post<{ id: string; code: string }>(`/projects/${projectId}/installation-inspections`, { ...f, positionIds: selected }),
    onSuccess: (r) => {
      toast.success(`Đã tạo phiếu ${r.code}`);
      qc.invalidateQueries({ queryKey: ['installation-inspections', projectId] });
      onClose();
      onCreated(r.id);
    },
    onError: (e) => (e instanceof ApiError && e.missing ? setErr(e) : toast.error(e)),
  });
  const pick = (drawing: (typeof drawings)[number] | undefined) => drawing?.approvalGroup === 'APPROVED_WITH_COMMENTS' && drawing.approvalComments;

  return (
    <Modal
      open
      onClose={onClose}
      title="Tạo phiếu nghiệm thu lắp đặt"
      size="xl"
      footer={<><Button variant="secondary" onClick={onClose}>Huỷ bỏ</Button><Button loading={save.isPending} disabled={!selected.length} onClick={() => { setErr(null); save.mutate(); }}>Tạo phiếu ({selected.length} vị trí)</Button></>}
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Công đoạn" required>
            <select className="input" value={f.stage} onChange={(e) => { setF({ ...f, stage: e.target.value }); setSelected([]); }}>
              {Object.entries(STAGE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </Field>
          <Field label="Hạng mục" required>
            <select className="input" value={f.workItemId} onChange={(e) => { setF({ ...f, workItemId: e.target.value }); setSelected([]); }}>
              <option value="">— Chọn —</option>
              {wiQ.data?.items.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </Field>
          <Field label="Ngày kiểm tra"><input type="date" className="input" value={f.inspectionDate} onChange={set('inspectionDate')} /></Field>
          <Field label="Ngày thi công"><input type="date" className="input" value={f.constructionDate} onChange={set('constructionDate')} /></Field>
          <Field label={`Bản vẽ thi công đã ký duyệt${['FRAME', 'FINISH', 'INTERNAL'].includes(f.stage) ? '' : ' (không bắt buộc)'}`} required={['FRAME', 'FINISH', 'INTERNAL'].includes(f.stage)} className="lg:col-span-2">
            <select className="input" value={f.drawingVersionId} onChange={set('drawingVersionId')}>
              <option value="">— Chọn bản vẽ —</option>
              {drawings.map((v) => <option key={v.id} value={v.id}>{v.document.code} Rev.{v.revision} — {v.document.name}{v.approvalGroup === 'APPROVED_WITH_COMMENTS' ? ' (mã B)' : ''}</option>)}
            </select>
          </Field>
          <Field label="Biện pháp thi công đã ký duyệt" className="lg:col-span-2">
            <select className="input" value={f.methodVersionId} onChange={set('methodVersionId')}>
              <option value="">— Không chọn —</option>
              {methods.map((v) => <option key={v.id} value={v.id}>{v.document.code} Rev.{v.revision} — {v.document.name}</option>)}
            </select>
          </Field>
          <Field label="Loại công việc">
            <select className="input" value={f.workTypeId} onChange={set('workTypeId')}>
              <option value="">—</option>
              {wtQ.data?.items.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </Field>
          <Field label="Đội thi công" hint={teamsQ.data?.items.length === 0 ? 'Admin thêm đơn vị loại Đội thi công' : undefined}>
            <select className="input" value={f.teamId} onChange={set('teamId')}>
              <option value="">—</option>
              {teamsQ.data?.items.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>
          <Field label="Ghi chú" className="lg:col-span-2"><input className="input" value={f.note} onChange={set('note')} /></Field>
        </div>
        {pick(drawings.find((d) => d.id === f.drawingVersionId)) && (
          <p className="rounded-md bg-amber-50 p-2 text-sm text-amber-900">Bản vẽ duyệt kèm ý kiến (mã B): {drawings.find((d) => d.id === f.drawingVersionId)?.approvalComments}</p>
        )}
        {f.workItemId && (
          <div className={clsx('rounded-md p-2 text-sm', tpl ? 'bg-slate-50 text-slate-700' : f.stage === 'SUPERVISOR' ? 'bg-slate-50 text-slate-600' : 'bg-red-50 text-red-800')}>
            {tpl ? (
              <>Checklist sẽ dùng: <b>{tpl.name}</b> (phiên bản {tpl.version}, {tpl.items.length} tiêu chí)</>
            ) : f.stage === 'SUPERVISOR' ? (
              'Nghiệm thu tư vấn: không bắt buộc checklist — ghi nhận kết quả theo biên bản của tư vấn.'
            ) : (
              <>Chưa có checklist mẫu cho cặp này. <Link className="underline" to="/categories?tab=checklists">Cấu hình checklist mẫu</Link></>
            )}
          </div>
        )}

        {f.workItemId && (
          <div>
            <div className="mb-2 flex flex-wrap items-end gap-2">
              <span className="label mb-0 mr-auto">Chọn vị trí ({selected.length} đã chọn, {okIds.length} đủ điều kiện)</span>
              <select className="input w-32 py-1.5" value={f.blockId} onChange={set('blockId')} aria-label="Block">
                <option value="">Mọi Block</option>
                {treeQ.data?.tree.map((b) => <option key={b.id} value={b.id}>Block {b.code}</option>)}
              </select>
              <select className="input w-32 py-1.5" value={f.floorId} onChange={set('floorId')} disabled={!block} aria-label="Tầng">
                <option value="">Mọi tầng</option>
                {block?.floors.map((fl) => <option key={fl.id} value={fl.id}>{fl.code}</option>)}
              </select>
              <Button size="sm" variant="secondary" onClick={() => setSelected(okIds)} disabled={!okIds.length}>Chọn tất cả đủ điều kiện</Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected([])}>Bỏ chọn</Button>
            </div>
            {eligQ.isLoading && <Spinner />}
            <div className="max-h-72 overflow-y-auto rounded-md border border-slate-200">
              {eligible.length === 0 && eligQ.data && <p className="p-3 text-sm text-slate-500">Không có vị trí thuộc hạng mục này.</p>}
              <ul className="divide-y divide-slate-100">
                {eligible.map((p) => (
                  <li key={p.id}>
                    <label className={clsx('flex items-center gap-2 px-3 py-1.5 text-sm', p.reason ? 'text-slate-400' : 'cursor-pointer hover:bg-slate-50')}>
                      <input type="checkbox" disabled={!!p.reason} checked={selected.includes(p.id)} onChange={(e) => setSelected((s) => (e.target.checked ? [...s, p.id] : s.filter((x) => x !== p.id)))} />
                      <span className="w-44 font-mono text-xs">{p.code}</span>
                      <StatusBadge map={QUALITY_STATUS} value={p.qualityStatus} />
                      {p.reason && <span className="truncate text-xs">{p.reason.replace(`${p.code}: `, '')}</span>}
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
        {err && (
          <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            {err.message}
            <MissingList missing={err.missing} />
          </div>
        )}
      </div>
    </Modal>
  );
}
