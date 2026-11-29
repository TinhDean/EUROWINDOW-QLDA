import { Link } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { qs } from '../lib/api';
import { Button, Card, PageHeader } from '../components/ui';
import { ExportButton, ReportFilterBar, useReportFilters } from '../components/reporting';

/**
 * Báo cáo và xuất dữ liệu (mục 11). Tối ưu: Excel tạo lúc tải và gửi thẳng về máy — không lưu file trên server;
 * bản in là trang HTML, cần PDF thì chọn "In → Lưu thành PDF" của trình duyệt (không sinh PDF ở server).
 */
export function ReportsPage() {
  const [f, setF, clear] = useReportFilters();
  const pos = { blockId: f.blockId, floorId: f.floorId, workItemId: f.workItemId };
  const def = { ...pos, from: f.from, to: f.to };
  const mat = { blockId: f.blockId, from: f.from, to: f.to };
  const doc = { blockId: f.blockId, workItemId: f.workItemId, from: f.from, to: f.to };
  const inst = { blockId: f.blockId, workItemId: f.workItemId, from: f.from, to: f.to };
  const rows: { title: string; desc: string; action: React.ReactNode }[] = [
    { title: 'Báo cáo tổng hợp theo Block và tầng', desc: 'Mỗi tầng: tổng vị trí, số vị trí theo từng nhóm tiến độ, % hoàn thành, lỗi đang mở / quá hạn / nghiêm trọng.', action: <ExportButton path="summary" params={pos} label="Xuất Excel" /> },
    { title: 'Danh sách vị trí sản phẩm', desc: 'Ba nhóm trạng thái và nhãn tổng hợp của từng vị trí.', action: <ExportButton path="positions" params={pos} label="Xuất Excel" /> },
    { title: 'Danh sách lỗi', desc: 'Mọi lỗi trong phạm vi lọc: trạng thái, hạn, quá hạn, đơn vị, người xử lý, số lần khắc phục lại.', action: <ExportButton path="defects" params={def} label="Xuất Excel" /> },
    { title: 'Nghiệm thu lắp đặt — từng lần kiểm tra', desc: 'Một dòng cho mỗi lần kiểm tra một vị trí (lần 1, lần 2, kết quả TVGS).', action: <ExportButton path="installation-inspections" params={inst} label="Xuất Excel" /> },
    { title: 'Nghiệm thu vật liệu — từng dòng vật tư', desc: 'Số lượng giao / đạt / không đạt, mã lô, hướng xử lý, lô được dùng hay chưa.', action: <ExportButton path="material-inspections" params={mat} label="Xuất Excel" /> },
    { title: 'Truy xuất lô vật tư', desc: 'Mọi mã lô và điều kiện được phép sử dụng (truy xuất đến vị trí lắp thuộc giai đoạn sau).', action: <ExportButton path="material-lots" label="Xuất Excel" /> },
    { title: 'Danh sách hồ sơ', desc: 'Revision mới nhất, revision hiệu lực, mã duyệt, ý kiến kèm theo.', action: <ExportButton path="documents" params={doc} label="Xuất Excel" /> },
  ];
  const prints = [
    { title: 'Danh sách lỗi theo đội thi công', to: `/defects/print${qs({ ...def, groupBy: 'responsible' })}` },
    { title: 'Danh sách lỗi theo tầng', to: `/defects/print${qs({ ...def, groupBy: 'floor' })}` },
  ];
  return (
    <div>
      <PageHeader title="Báo cáo" subtitle="Excel tạo ngay khi tải, không lưu trên server. Bản in là trang HTML — cần PDF thì chọn In → Lưu thành PDF trên trình duyệt." />
      <ReportFilterBar value={f} onChange={setF} onClear={clear} />
      <div className="grid gap-5 xl:grid-cols-3">
        <Card title="Xuất Excel (theo bộ lọc phía trên)" className="xl:col-span-2" bodyClassName="p-0">
          <ul className="divide-y divide-slate-100">
            {rows.map((r) => (
              <li key={r.title} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-[220px] flex-1">
                  <div className="font-medium text-slate-900">{r.title}</div>
                  <div className="text-xs text-slate-500">{r.desc}</div>
                </div>
                {r.action}
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Bản in">
          <ul className="space-y-2 text-sm">
            {prints.map((p) => (
              <li key={p.title}>
                <Link to={p.to} target="_blank"><Button variant="secondary" size="sm" icon={<Printer className="h-4 w-4" />}>{p.title}</Button></Link>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-500">In biên bản: mở từng phiếu nghiệm thu vật liệu / lắp đặt → nút "In biên bản".</p>
        </Card>
      </div>
    </div>
  );
}
