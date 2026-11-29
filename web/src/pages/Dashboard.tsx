import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { api, qs } from '../lib/api';
import { useProject } from '../lib/project';
import { CONSTRUCTION_STATUS, QUALITY_STATUS, SITE_STATUS } from '../lib/labels';
import { Card, EmptyState, ErrorBox, PageHeader, Spinner, StatCard, toneDot } from '../components/ui';
import type { BlockNode } from '../lib/types';
import type { MaterialStats } from './materials/MaterialInspectionsPage';
import type { InstallationStats } from './installation/InstallationInspectionsPage';
import type { DefectStats } from './defects/DefectsPage';
import { fmtQty } from '../lib/labels';

interface Stats {
  total: number;
  areas: number;
  blocks: number;
  floors: number;
  completed: number;
  site: Record<string, number>;
  construction: Record<string, number>;
  quality: Record<string, number>;
  sign: Record<string, number>;
  byBlock: { id: string; code: string; name: string; construction: Record<string, number> }[];
  materials: MaterialStats;
  installation: InstallationStats;
  defects: DefectStats;
  documents: { total: number; byStatus: Record<string, number>; approvedA: number; approvedB: number; revising: number; overdue: number };
}

export function DashboardPage() {
  const { projectId, project } = useProject();
  const [blockId, setBlockId] = useState('');
  const statsQ = useQuery({
    queryKey: ['stats', projectId, blockId],
    queryFn: () => api.get<Stats>(`/projects/${projectId}/stats`, { blockId }),
  });
  const treeQ = useQuery({ queryKey: ['tree', projectId], queryFn: () => api.get<{ tree: BlockNode[] }>(`/projects/${projectId}/tree`) });

  const s = statsQ.data;
  const link = (params: Record<string, string>) => `/project${qs({ tab: 'positions', blockId, ...params })}`;

  return (
    <div>
      <PageHeader
        title="Dashboard"
        subtitle={`${project?.code} — ${project?.name}`}
        actions={
          <select className="input w-44 py-1.5" value={blockId} onChange={(e) => setBlockId(e.target.value)} aria-label="Lọc theo Block">
            <option value="">Tất cả Block</option>
            {treeQ.data?.tree.map((b) => (
              <option key={b.id} value={b.id}>
                Block {b.code}
              </option>
            ))}
          </select>
        }
      />
      {statsQ.isLoading && <Spinner />}
      <ErrorBox error={statsQ.error} />
      {s && (
        <section className="mb-5">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Hồ sơ</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-9">
            <StatCard label="Tổng số hồ sơ" value={s.documents.total} tone="slate" to="/documents" />
            <StatCard label="Chưa ký" value={s.documents.byStatus.UNSIGNED ?? 0} tone="gray" to="/documents?status=UNSIGNED&effective=false" />
            <StatCard label="Đã ký" value={s.documents.byStatus.SIGNED ?? 0} tone="violet" to="/documents?status=SIGNED&effective=false" />
            <StatCard label="Đang trình duyệt" value={s.documents.byStatus.SUBMITTED ?? 0} tone="blue" to="/documents?status=SUBMITTED&effective=false" />
            <StatCard label="Đã ký duyệt (A)" value={s.documents.approvedA} tone="green" to="/documents?approvalGroup=APPROVED" />
            <StatCard label="Duyệt kèm ý kiến (B)" value={s.documents.approvedB} tone="amber" to="/documents?approvalGroup=APPROVED_WITH_COMMENTS" />
            <StatCard label="Bị trả về" value={s.documents.byStatus.REJECTED ?? 0} tone="red" to="/documents?status=REJECTED&effective=false" />
            <StatCard label="Đang lập revision mới" value={s.documents.revising} tone="blue" to="/documents?revising=true" />
            <StatCard label="Chờ ký / duyệt quá hạn" value={s.documents.overdue} tone="red" to="/documents?overdue=true" />
          </div>
        </section>
      )}
      {s && (
        <section className="mb-5">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Nghiệm thu vật liệu</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
            <StatCard label="Tổng số phiếu" value={s.materials.total} tone="slate" to="/inspections/materials" />
            <StatCard label="Đang chờ nghiệm thu" value={s.materials.waiting} tone="blue" to="/inspections/materials?inspectionStatus=NOT_INSPECTED,INSPECTING" />
            <StatCard label="Phiếu đạt" value={s.materials.byStatus.PASSED ?? 0} tone="green" to="/inspections/materials?inspectionStatus=PASSED" />
            <StatCard label="Đạt một phần" value={s.materials.byStatus.PARTIAL ?? 0} tone="amber" to="/inspections/materials?inspectionStatus=PARTIAL" />
            <StatCard label="Phiếu không đạt" value={s.materials.byStatus.FAILED ?? 0} tone="red" to="/inspections/materials?inspectionStatus=FAILED" />
            <StatCard label="Chờ bổ sung hồ sơ" value={s.materials.byStatus.AWAITING_DOCS ?? 0} tone="violet" to="/inspections/materials?inspectionStatus=AWAITING_DOCS" />
            <StatCard label="Lô đang cách ly" value={s.materials.quarantinedLots} tone="red" to="/inspections/materials?quarantined=true" />
            <StatCard
              label="SL không đạt theo hướng xử lý"
              value={fmtQty(s.materials.failedQty)}
              tone="amber"
              hint={`Trả ${fmtQty(s.materials.byDisposition.RETURN ?? 0)} · Đổi ${fmtQty(s.materials.byDisposition.EXCHANGE ?? 0)} · Cách ly ${fmtQty(s.materials.byDisposition.QUARANTINE ?? 0)} · Có ĐK ${fmtQty(s.materials.byDisposition.CONDITIONAL ?? 0)} · Chưa xử lý ${fmtQty(s.materials.byDisposition.NONE ?? 0)}`}
            />
          </div>
        </section>
      )}
      {s && (
        <section className="mb-5">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Quản lý lỗi</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
            <StatCard label="Tổng số lỗi" value={s.defects.total} tone="slate" to="/defects" />
            <StatCard label="Lỗi mới phát sinh" value={s.defects.byStatus.NEW ?? 0} tone="red" to="/defects?status=NEW" />
            <StatCard label="Lỗi đang xử lý" value={s.defects.inProgress} tone="blue" to="/defects?status=REPORTED,IN_PROGRESS" />
            <StatCard label="Chờ kiểm tra lại" value={s.defects.byStatus.AWAITING_RECHECK ?? 0} tone="violet" to="/defects?status=AWAITING_RECHECK" />
            <StatCard label="Lỗi đã đóng" value={s.defects.byStatus.CLOSED ?? 0} tone="green" to="/defects?status=CLOSED" />
            <StatCard label="Lỗi quá hạn" value={s.defects.overdue} tone="red" to="/defects?overdue=true" />
            <StatCard label="Nghiêm trọng đang mở" value={s.defects.criticalOpen} tone="red" hint={`TB khắc phục ${s.defects.avgFixDays ?? '—'} ngày`} to="/defects?severityCode=CRITICAL&open=true" />
          </div>
          <div className="mt-3 grid gap-3 lg:grid-cols-3">
            <Breakdown title="Lỗi theo hạng mục" data={s.defects.byWorkItem} />
            <Breakdown title="Lỗi theo loại" data={s.defects.byType} />
            <Breakdown title="Lỗi theo đơn vị chịu trách nhiệm" data={s.defects.byResponsible} />
          </div>
        </section>
      )}
      {s && s.total === 0 && (
        <Card>
          <EmptyState
            title="Dự án chưa có vị trí sản phẩm"
            description="Vào mục Dự án để tạo cấu trúc Block, tầng, khu vực và nhập danh sách vị trí từ Excel."
          />
        </Card>
      )}
      {s && s.total > 0 && (
        <div className="space-y-5">
          <section>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Nghiệm thu lắp đặt (đếm theo vị trí)</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
              <StatCard label="Tổng số vị trí" value={s.total.toLocaleString('vi-VN')} hint={`${s.areas} khu vực · ${s.floors} tầng`} tone="slate" to={link({})} />
              <StatCard label="Chưa có mặt bằng" value={s.site.NOT_READY ?? 0} tone="gray" to={link({ siteStatus: 'NOT_READY' })} />
              <StatCard label="Đã có mặt bằng" value={s.site.READY ?? 0} tone="blue" to={link({ siteStatus: 'READY' })} />
              <StatCard label="Bị vướng/cấn" value={s.site.OBSTRUCTED ?? 0} tone="red" to={link({ siteStatus: 'OBSTRUCTED' })} />
              <StatCard label="Đang thi công" value={s.construction.IN_PROGRESS ?? 0} tone="blue" to={link({ constructionStatus: 'IN_PROGRESS' })} />
              <StatCard label="Đã lắp đặt" value={s.construction.INSTALLED ?? 0} tone="green" to={link({ constructionStatus: 'INSTALLED' })} />
              <StatCard label="Đã nghiệm thu nội bộ" value={s.quality.INTERNAL_PASSED ?? 0} tone="teal" to={link({ qualityStatus: 'INTERNAL_PASSED' })} />
              <StatCard label="Đã nghiệm thu TVGS" value={s.quality.SUPERVISOR_PASSED ?? 0} tone="green" to={link({ qualityStatus: 'SUPERVISOR_PASSED' })} />
              <StatCard label="Hoàn thành" value={s.completed} tone="green" hint="Lắp đặt + TVGS đạt + ký đủ" to={link({ completed: 'true' })} />
              <StatCard label="Không đạt – cần khắc phục" value={s.quality.FAILED_NEEDS_FIX ?? 0} tone="red" to={link({ qualityStatus: 'FAILED_NEEDS_FIX' })} />
              <StatCard label="Đã trình TVGS (chờ kết quả)" value={s.quality.SUBMITTED_TO_SUPERVISOR ?? 0} tone="blue" to={link({ qualityStatus: 'SUBMITTED_TO_SUPERVISOR' })} />
              <StatCard
                label="Tỷ lệ đạt lần đầu"
                value={s.installation.firstPass.rate == null ? '—' : `${s.installation.firstPass.rate}%`}
                tone="teal"
                hint={`Nghiệm thu nội bộ: ${s.installation.firstPass.pass}/${s.installation.firstPass.total}`}
                to="/inspections/installation?stage=INTERNAL"
              />
            </div>
          </section>

          <div className="grid gap-5 xl:grid-cols-2">
            <Card title="Tiến độ thi công theo Block (số vị trí)">
              <StackedBars rows={s.byBlock.map((b) => ({ label: `Block ${b.code}`, values: b.construction }))} map={CONSTRUCTION_STATUS} />
            </Card>
            <Card title="Trạng thái chất lượng">
              <Distribution values={s.quality} map={QUALITY_STATUS} total={s.total} />
              <p className="mt-3 text-xs text-slate-500">Số liệu lỗi được bổ sung khi triển khai giai đoạn 5.</p>
            </Card>
          </div>
          <Card title="Trạng thái mặt bằng">
            <Distribution values={s.site} map={SITE_STATUS} total={s.total} />
          </Card>
        </div>
      )}
    </div>
  );
}

function StackedBars({ rows, map }: { rows: { label: string; values: Record<string, number> }[]; map: typeof CONSTRUCTION_STATUS }) {
  const keys = Object.keys(map);
  if (rows.length === 0) return <EmptyState title="Chưa có Block" />;
  return (
    <div>
      <div className="space-y-2.5">
        {rows.map((r) => {
          const total = keys.reduce((s, k) => s + (r.values[k] ?? 0), 0);
          return (
            <div key={r.label} className="flex items-center gap-3">
              <div className="w-20 shrink-0 text-sm font-medium text-slate-700">{r.label}</div>
              <div className="flex h-5 flex-1 overflow-hidden rounded bg-slate-100">
                {keys.map((k) =>
                  r.values[k] ? (
                    <div
                      key={k}
                      className={clsx(toneDot[map[k].tone], 'h-full')}
                      style={{ width: `${(r.values[k] / total) * 100}%` }}
                      title={`${map[k].label}: ${r.values[k]}`}
                    />
                  ) : null,
                )}
              </div>
              <div className="w-14 shrink-0 text-right text-sm tabular-nums text-slate-600">{total}</div>
            </div>
          );
        })}
      </div>
      <Legend map={map} />
    </div>
  );
}

function Distribution({ values, map, total }: { values: Record<string, number>; map: typeof CONSTRUCTION_STATUS; total: number }) {
  return (
    <ul className="space-y-1.5">
      {Object.entries(map).map(([k, def]) => {
        const v = values[k] ?? 0;
        return (
          <li key={k} className="flex items-center gap-3 text-sm">
            <span className={clsx('h-2.5 w-2.5 shrink-0 rounded-full', toneDot[def.tone])} />
            <span className="flex-1 text-slate-700">{def.label}</span>
            <span className="w-28">
              <span className="block h-1.5 rounded bg-slate-100">
                <span className={clsx('block h-1.5 rounded', toneDot[def.tone])} style={{ width: `${total ? (v / total) * 100 : 0}%` }} />
              </span>
            </span>
            <span className="w-12 text-right tabular-nums text-slate-600">{v}</span>
          </li>
        );
      })}
    </ul>
  );
}

function Legend({ map }: { map: typeof CONSTRUCTION_STATUS }) {
  return (
    <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1">
      {Object.entries(map).map(([k, d]) => (
        <span key={k} className="flex items-center gap-1.5 text-xs text-slate-600">
          <span className={clsx('h-2.5 w-2.5 rounded-sm', toneDot[d.tone])} />
          {d.label}
        </span>
      ))}
    </div>
  );
}

function Breakdown({ title, data }: { title: string; data: Record<string, { total: number; open: number }> }) {
  const rows = Object.entries(data).sort((a, b) => b[1].total - a[1].total).slice(0, 6);
  const max = Math.max(1, ...rows.map(([, v]) => v.total));
  return (
    <div className="card p-3">
      <div className="mb-2 text-xs font-semibold text-slate-600">{title}</div>
      {rows.length === 0 && <p className="text-xs text-slate-400">Chưa có dữ liệu</p>}
      <ul className="space-y-1.5">
        {rows.map(([k, v]) => (
          <li key={k} className="text-xs">
            <div className="flex justify-between"><span className="truncate text-slate-700">{k}</span><span className="tabular-nums text-slate-600">{v.open} mở / {v.total}</span></div>
            <div className="mt-0.5 h-1.5 rounded bg-slate-100"><div className="h-1.5 rounded bg-red-400" style={{ width: `${(v.total / max) * 100}%` }} /></div>
          </li>
        ))}
      </ul>
    </div>
  );
}
