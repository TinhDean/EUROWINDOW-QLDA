import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { api, type Paged } from '../../lib/api';
import { useProject } from '../../lib/project';
import { Button, ErrorBox, Spinner } from '../../components/ui';
import { DEFECT_STATUS, fmtDate } from '../../lib/labels';
import type { DefectItem } from '../../lib/types';

/** In danh sách lỗi theo đội thi công hoặc theo tầng — để giao việc tại hiện trường (mục 7.4). */
export function DefectsPrintPage() {
  const { projectId, project } = useProject();
  const [params] = useSearchParams();
  const groupBy = params.get('groupBy') === 'floor' ? 'floor' : 'responsible';
  const filters = Object.fromEntries([...params.entries()].filter(([k]) => k !== 'groupBy'));
  const q = useQuery({
    queryKey: ['defects', projectId, 'print', filters],
    queryFn: () => api.get<Paged<DefectItem>>(`/projects/${projectId}/defects`, { open: filters.status ? undefined : 'true', ...filters, sort: 'position', pageSize: 500 }),
  });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBox error={q.error} />;
  const groups = new Map<string, DefectItem[]>();
  for (const d of q.data!.items) {
    const k = groupBy === 'floor' ? `Block ${d.position.block.code} · ${d.position.floor.name}` : d.responsibleOrg?.name ?? d.responsibleText ?? 'Chưa giao đơn vị';
    groups.set(k, [...(groups.get(k) ?? []), d]);
  }
  return (
    <div className="min-h-screen bg-slate-100 py-6 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-[297mm] justify-end px-4 print:hidden">
        <Button icon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>In / Lưu PDF</Button>
      </div>
      <article className="mx-auto max-w-[297mm] bg-white px-[12mm] py-[10mm] text-[12px] text-black shadow print:shadow-none">
        <header className="flex justify-between">
          <div>
            <div className="font-bold uppercase">{project?.facadeContractor?.name ?? 'Nhà thầu nhôm kính'}</div>
            <div>Dự án: {project?.code} — {project?.name}</div>
          </div>
          <div className="text-right">Ngày in: {fmtDate(new Date().toISOString())}<div>{q.data!.total} lỗi</div></div>
        </header>
        <h1 className="mt-4 text-center text-lg font-bold uppercase">Danh sách lỗi cần khắc phục — {groupBy === 'floor' ? 'theo tầng' : 'theo đội / đơn vị'}</h1>
        {[...groups.entries()].map(([g, items]) => (
          <section key={g} className="mt-5 break-inside-avoid-page">
            <h2 className="mb-1 font-bold">{g} ({items.length})</h2>
            <table className="w-full border-collapse [&_td]:border [&_td]:border-black [&_td]:px-1.5 [&_td]:py-1 [&_th]:border [&_th]:border-black [&_th]:bg-slate-100 [&_th]:px-1.5 [&_th]:py-1">
              <thead>
                <tr><th>TT</th><th>Mã lỗi</th><th>Vị trí</th><th>Mô tả / điểm lỗi</th><th>Mức độ</th><th>Hạn</th><th>Người xử lý</th><th>Trạng thái</th><th className="w-28">Xác nhận đã sửa</th></tr>
              </thead>
              <tbody>
                {items.map((d, i) => (
                  <tr key={d.id}>
                    <td className="text-center">{i + 1}</td>
                    <td>{d.code}</td>
                    <td className="font-mono">{d.position.code}</td>
                    <td>{d.description}{d.locationNote ? ` — ${d.locationNote}` : ''}</td>
                    <td>{d.severity.name}</td>
                    <td className={d.overdue ? 'font-bold' : ''}>{fmtDate(d.dueDate)}{d.overdue ? ' (QUÁ HẠN)' : ''}</td>
                    <td>{d.assignee?.fullName ?? ''}</td>
                    <td>{DEFECT_STATUS[d.status].label}</td>
                    <td />
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </article>
    </div>
  );
}
