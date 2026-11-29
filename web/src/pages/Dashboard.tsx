import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, qs } from '../lib/api';
import { useProject } from '../lib/project';
import { Card, EmptyState, ErrorBox, PageHeader, Spinner, StatCard } from '../components/ui';
import { BarList, Legend, RateTile, StackedBar, WeeklyBars, type Segment } from '../components/charts';
import { ExportButton, FloorGridModal, ReportFilterBar, useReportFilters, type ReportFilters } from '../components/reporting';
import { PROGRESS, PROGRESS_ORDER, fmtQty } from '../lib/labels';
import type { MaterialStats } from './materials/MaterialInspectionsPage';
import type { InstallationStats } from './installation/InstallationInspectionsPage';
import type { DefectStats } from './defects/DefectsPage';

interface Stats {
  total: number;
  areas: number;
  floors: number;
  completed: number;
  progress: Record<string, number>;
  quality: Record<string, number>;
  byBlock: { id: string; code: string; progress: Record<string, number> }[];
  documents: { total: number; byStatus: Record<string, number>; approvedA: number; approvedB: number; revising: number; overdue: number };
  materials: MaterialStats;
  installation: InstallationStats & { afterFix: { pass: number; fail: number; total: number; rate: number | null } };
  defects: DefectStats;
}
interface Matrix {
  blocks: { id: string; code: string; floors: { id: string; code: string; name: string; total: number; progress: Record<string, number> }[] }[];
}

/** Tham số lọc áp cho từng danh sách — để số trên Dashboard khớp với danh sách khi bấm vào. */
const scopeFor = (f: ReportFilters) => ({
  positions: { blockId: f.blockId, floorId: f.floorId, workItemId: f.workItemId },
  defects: { blockId: f.blockId, floorId: f.floorId, workItemId: f.workItemId, from: f.from, to: f.to },
  materials: { blockId: f.blockId, from: f.from, to: f.to },
  documents: { blockId: f.blockId, workItemId: f.workItemId, from: f.from, to: f.to },
});

export function DashboardPage() {
  const { projectId, project } = useProject();
  const [f, setF, clear] = useReportFilters();
  const [floorGrid, setFloorGrid] = useState<string | null>(null);
  const statsQ = useQuery({ queryKey: ['stats', projectId, f], queryFn: () => api.get<Stats>(`/projects/${projectId}/stats`, f), placeholderData: (p) => p });
  const matrixQ = useQuery({ queryKey: ['matrix', projectId, f.blockId, f.workItemId], queryFn: () => api.get<Matrix>(`/projects/${projectId}/reports/matrix`, { blockId: f.blockId, workItemId: f.workItemId }) });
  const s = statsQ.data;
  const sc = scopeFor(f);
  const pos = (p: Record<string, string>) => `/project${qs({ tab: 'positions', ...sc.positions, ...p })}`;
  const def = (p: Record<string, string>) => `/defects${qs({ ...sc.defects, ...p })}`;
  const mat = (p: Record<string, string>) => `/inspections/materials${qs({ ...sc.materials, ...p })}`;
  const doc = (p: Record<string, string>) => `/documents${qs({ ...sc.documents, ...p })}`;
  const progressSegs = (counts: Record<string, number>, extra: Record<string, string> = {}): Segment[] =>
    PROGRESS_ORDER.map((k) => ({ key: k, label: PROGRESS[k].label, color: PROGRESS[k].color, value: counts[k] ?? 0, to: pos({ progress: k, ...extra }) }));

  return (
    <div>
      <PageHeader title="Dashboard" subtitle={`${project?.code} — ${project?.name}`} actions={<ExportButton path="summary" params={f} label="Xuất báo cáo tổng hợp" />} />
      <ReportFilterBar value={f} onChange={setF} onClear={clear} />
      {statsQ.isLoading && <Spinner />}
      <ErrorBox error={statsQ.error} />
      {s && (
        <div className="space-y-6">
          <section>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Tiến độ nghiệm thu lắp đặt (đếm theo vị trí)</h2>
            {s.total === 0 ? (
              <Card><EmptyState title="Không có vị trí trong phạm vi lọc" /></Card>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
                  <StatCard label="Tổng số vị trí" value={s.total.toLocaleString('vi-VN')} hint={`${s.areas} khu vực · ${s.floors} tầng`} tone="slate" to={pos({})} />
                  {PROGRESS_ORDER.map((k) => (
                    <StatCard key={k} label={PROGRESS[k].label} value={s.progress[k] ?? 0} tone={PROGRESS[k].tone} hint={`${s.total ? Math.round(((s.progress[k] ?? 0) / s.total) * 100) : 0}%`} to={pos({ progress: k })} />
                  ))}
                </div>
                <div className="mt-4 grid gap-4 xl:grid-cols-2">
                  <Card title="Tiến độ theo Block (số vị trí)">
                    <div className="space-y-3">
                      {s.byBlock.map((b) => {
                        const total = Object.values(b.progress).reduce((a, n) => a + n, 0);
                        return (
                          <div key={b.id} className="flex items-center gap-3">
                            <div className="w-16 shrink-0 text-sm font-medium text-slate-700">Block {b.code}</div>
                            <div className="flex-1"><StackedBar segments={progressSegs(b.progress, { blockId: b.id })} total={total} /></div>
                            <div className="w-24 shrink-0 text-right text-xs tabular-nums text-slate-600">{total} · {total ? Math.round(((b.progress.COMPLETED ?? 0) / total) * 100) : 0}% HT</div>
                          </div>
                        );
                      })}
                    </div>
                    <Legend segments={progressSegs(s.progress)} />
                  </Card>
                  <Card title="Tỷ lệ đạt">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <RateTile title="Nghiệm thu nội bộ — đạt ngay lần đầu" pass={s.installation.firstPass.pass} fail={s.installation.firstPass.fail} to="/inspections/installation?stage=INTERNAL" />
                      <RateTile title="Nghiệm thu nội bộ — kiểm tra lại sau khắc phục" pass={s.installation.afterFix.pass} fail={s.installation.afterFix.fail} />
                      <RateTile
                        title="Vật liệu — phiếu đạt hoàn toàn"
                        pass={s.materials.byStatus.PASSED ?? 0}
                        fail={(s.materials.byStatus.FAILED ?? 0) + (s.materials.byStatus.PARTIAL ?? 0)}
                        hint={`${s.materials.byStatus.PARTIAL ?? 0} đạt một phần`}
                        to={mat({ inspectionStatus: 'PASSED' })}
                      />
                      <div className="card p-4 text-sm">
                        <div className="text-xs font-medium text-slate-500">Trình tư vấn giám sát</div>
                        <div className="mt-1 text-2xl font-semibold tabular-nums">{s.quality.SUBMITTED_TO_SUPERVISOR ?? 0}</div>
                        <div className="mt-1.5 text-xs text-slate-500">vị trí đã trình, chờ kết quả · {s.quality.SUPERVISOR_REQUESTED_FIX ?? 0} vị trí tư vấn yêu cầu khắc phục</div>
                      </div>
                    </div>
                  </Card>
                </div>
              </>
            )}
          </section>

          <Card title="Ma trận Block × tầng — bấm một ô để xem từng vị trí của tầng">
            {matrixQ.isLoading && <Spinner />}
            {matrixQ.data && <MatrixTable data={matrixQ.data} highlightFloor={f.floorId} onOpen={setFloorGrid} />}
          </Card>

          <section>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Hồ sơ</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-9">
              <StatCard label="Tổng số hồ sơ" value={s.documents.total} tone="slate" to={doc({})} />
              <StatCard label="Chưa ký" value={s.documents.byStatus.UNSIGNED ?? 0} tone="gray" to={doc({ status: 'UNSIGNED', effective: 'false' })} />
              <StatCard label="Đã ký" value={s.documents.byStatus.SIGNED ?? 0} tone="violet" to={doc({ status: 'SIGNED', effective: 'false' })} />
              <StatCard label="Đang trình duyệt" value={s.documents.byStatus.SUBMITTED ?? 0} tone="blue" to={doc({ status: 'SUBMITTED', effective: 'false' })} />
              <StatCard label="Đã ký duyệt (A)" value={s.documents.approvedA} tone="green" to={doc({ approvalGroup: 'APPROVED' })} />
              <StatCard label="Duyệt kèm ý kiến (B)" value={s.documents.approvedB} tone="amber" to={doc({ approvalGroup: 'APPROVED_WITH_COMMENTS' })} />
              <StatCard label="Bị trả về" value={s.documents.byStatus.REJECTED ?? 0} tone="red" to={doc({ status: 'REJECTED', effective: 'false' })} />
              <StatCard label="Đang lập revision mới" value={s.documents.revising} tone="blue" to={doc({ revising: 'true' })} />
              <StatCard label="Chờ ký / duyệt quá hạn" value={s.documents.overdue} tone="red" to={doc({ overdue: 'true' })} />
            </div>
          </section>

          <section>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Nghiệm thu vật liệu {f.floorId || f.workItemId ? '(lọc theo Block và ngày)' : ''}</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
              <StatCard label="Tổng số phiếu" value={s.materials.total} tone="slate" to={mat({})} />
              <StatCard label="Đang chờ nghiệm thu" value={s.materials.waiting} tone="blue" to={mat({ inspectionStatus: 'NOT_INSPECTED,INSPECTING' })} />
              <StatCard label="Phiếu đạt" value={s.materials.byStatus.PASSED ?? 0} tone="green" to={mat({ inspectionStatus: 'PASSED' })} />
              <StatCard label="Phiếu không đạt" value={s.materials.byStatus.FAILED ?? 0} tone="red" to={mat({ inspectionStatus: 'FAILED' })} />
              <StatCard label="Chờ bổ sung hồ sơ" value={s.materials.byStatus.AWAITING_DOCS ?? 0} tone="violet" to={mat({ inspectionStatus: 'AWAITING_DOCS' })} />
              <StatCard label="Lô đang cách ly" value={s.materials.quarantinedLots} tone="red" to={mat({ quarantined: 'true' })} />
              <StatCard
                label="SL không đạt theo hướng xử lý"
                value={fmtQty(s.materials.failedQty)}
                tone="amber"
                hint={`Trả ${fmtQty(s.materials.byDisposition.RETURN ?? 0)} · Đổi ${fmtQty(s.materials.byDisposition.EXCHANGE ?? 0)} · Cách ly ${fmtQty(s.materials.byDisposition.QUARANTINE ?? 0)} · Có ĐK ${fmtQty(s.materials.byDisposition.CONDITIONAL ?? 0)} · Chưa xử lý ${fmtQty(s.materials.byDisposition.NONE ?? 0)}`}
              />
            </div>
          </section>

          <section>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Quản lý lỗi</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
              <StatCard label="Tổng số lỗi" value={s.defects.total} tone="slate" to={def({})} />
              <StatCard label="Mới phát sinh" value={s.defects.byStatus.NEW ?? 0} tone="red" to={def({ status: 'NEW' })} />
              <StatCard label="Đang xử lý" value={s.defects.inProgress} tone="blue" to={def({ status: 'REPORTED,IN_PROGRESS' })} />
              <StatCard label="Chờ kiểm tra lại" value={s.defects.byStatus.AWAITING_RECHECK ?? 0} tone="violet" to={def({ status: 'AWAITING_RECHECK' })} />
              <StatCard label="Đã đóng" value={s.defects.byStatus.CLOSED ?? 0} tone="green" to={def({ status: 'CLOSED' })} />
              <StatCard label="Quá hạn" value={s.defects.overdue} tone="red" to={def({ overdue: 'true' })} />
              <StatCard label="Nghiêm trọng đang mở" value={s.defects.criticalOpen} tone="red" hint={`TB khắc phục ${s.defects.avgFixDays ?? '—'} ngày`} to={def({ severityCode: 'CRITICAL', open: 'true' })} />
            </div>
            <div className="mt-4 grid gap-4 lg:grid-cols-2 xl:grid-cols-4">
              <Card title="Lỗi phát sinh / đóng theo tuần">
                <WeeklyBars data={s.defects.trend} series={[{ key: 'opened', label: 'Phát sinh', color: '#f47230' }, { key: 'closed', label: 'Đóng', color: '#257de0' }]} />
              </Card>
              <Card title="Lỗi theo hạng mục"><BarList rows={breakdown(s.defects.byWorkItem)} color="#ec4647" /></Card>
              <Card title="Lỗi theo loại"><BarList rows={breakdown(s.defects.byType)} color="#ec4647" /></Card>
              <Card title="Lỗi theo mức độ"><BarList rows={breakdown(s.defects.bySeverity)} color="#ec4647" /></Card>
            </div>
          </section>
        </div>
      )}
      {floorGrid && <FloorGridModal floorId={floorGrid} workItemId={f.workItemId || undefined} onClose={() => setFloorGrid(null)} />}
    </div>
  );
}

const breakdown = (m: Record<string, { total: number; open: number }>) =>
  Object.entries(m)
    .sort((a, b) => b[1].total - a[1].total)
    .slice(0, 8)
    .map(([label, v]) => ({ label, value: v.total, sub: `${v.open} mở` }));

/** Ma trận Block × tầng: hàng là tầng (cao xuống thấp), cột là Block; mỗi ô thanh xếp chồng nhỏ + tổng + % hoàn thành. */
function MatrixTable({ data, highlightFloor, onOpen }: { data: Matrix; highlightFloor?: string; onOpen: (floorId: string) => void }) {
  const floorCodes = [...new Set(data.blocks.flatMap((b) => b.floors.map((f) => f.code)))].sort((a, b) => b.localeCompare(a, 'vi', { numeric: true }));
  if (data.blocks.length === 0) return <EmptyState title="Chưa có Block" />;
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full border-separate border-spacing-1 text-xs">
        <thead>
          <tr>
            <th className="w-16 text-left font-semibold text-slate-500">Tầng</th>
            {data.blocks.map((b) => <th key={b.id} className="min-w-[160px] text-left font-semibold text-slate-600">Block {b.code}</th>)}
          </tr>
        </thead>
        <tbody>
          {floorCodes.map((code) => (
            <tr key={code}>
              <td className="font-medium text-slate-600">{code}</td>
              {data.blocks.map((b) => {
                const fl = b.floors.find((x) => x.code === code);
                if (!fl) return <td key={b.id} className="rounded bg-slate-50" />;
                const done = fl.progress.COMPLETED ?? 0;
                return (
                  <td key={b.id} className="p-0">
                    <button
                      onClick={() => fl.total && onOpen(fl.id)}
                      disabled={!fl.total}
                      className={`block w-full rounded border p-1.5 text-left hover:border-brand-400 hover:bg-brand-50/40 disabled:cursor-default disabled:opacity-50 ${highlightFloor === fl.id ? 'border-brand-500' : 'border-slate-200'}`}
                      title={PROGRESS_ORDER.filter((k) => fl.progress[k]).map((k) => `${PROGRESS[k].label}: ${fl.progress[k]}`).join('\n')}
                    >
                      <StackedBar segments={PROGRESS_ORDER.map((k) => ({ key: k, label: PROGRESS[k].label, color: PROGRESS[k].color, value: fl.progress[k] ?? 0 }))} total={fl.total} height={10} />
                      <div className="mt-1 flex justify-between tabular-nums text-slate-600">
                        <span>{fl.total} vị trí</span>
                        <span>{fl.total ? Math.round((done / fl.total) * 100) : 0}% HT</span>
                      </div>
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <Legend segments={PROGRESS_ORDER.map((k) => ({ key: k, label: PROGRESS[k].label, color: PROGRESS[k].color, value: 0 }))} showValues={false} />
    </div>
  );
}
