import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Download, FileSpreadsheet, RotateCcw, Upload } from 'lucide-react';
import { api, downloadFile } from '../../lib/api';
import { useProject } from '../../lib/project';
import { useToast } from '../../components/Toast';
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorBox, Spinner } from '../../components/ui';
import { fmtDateTime } from '../../lib/labels';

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
  designSize?: string;
}
interface Preview {
  attachmentId: string;
  fileName: string;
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

export function ImportTab() {
  const { projectId, can } = useProject();
  const editable = can('PROJECT_STRUCTURE');
  const qc = useQueryClient();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [show, setShow] = useState<'ALL' | 'VALID' | 'ERROR' | 'DUPLICATE'>('ALL');
  const [undo, setUndo] = useState<ImportRow | null>(null);

  const importsQ = useQuery({ queryKey: ['imports', projectId], queryFn: () => api.get<{ items: ImportRow[] }>(`/projects/${projectId}/imports`) });

  const upload = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append('file', file);
      return api.upload<Preview>(`/projects/${projectId}/imports/preview`, fd);
    },
    onSuccess: (p) => {
      setPreview(p);
      setShow(p.summary.error + p.summary.duplicate > 0 ? 'ALL' : 'VALID');
    },
    onError: toast.error,
  });

  const commit = useMutation({
    mutationFn: () => api.post<ImportRow>(`/projects/${projectId}/imports/commit`, { attachmentId: preview!.attachmentId }),
    onSuccess: (r) => {
      toast.success(`Đã nhập ${r.createdRows} vị trí`);
      setPreview(null);
      ['imports', 'positions', 'tree', 'stats', 'product-types'].forEach((k) => qc.invalidateQueries({ queryKey: [k, projectId] }));
    },
    onError: toast.error,
  });

  const undoM = useMutation({
    mutationFn: (id: string) => api.post<{ removed: number }>(`/projects/${projectId}/imports/${id}/undo`),
    onSuccess: (r) => {
      toast.success(`Đã hoàn tác, xoá ${r.removed} vị trí`);
      ['imports', 'positions', 'tree', 'stats', 'product-types'].forEach((k) => qc.invalidateQueries({ queryKey: [k, projectId] }));
    },
    onError: toast.error,
    onSettled: () => setUndo(null),
  });

  const items = preview?.items.filter((i) => show === 'ALL' || i.status === show) ?? [];

  return (
    <div className="space-y-5">
      {editable && (
        <Card title="Nhập danh sách vị trí từ Excel">
          <ol className="mb-4 grid gap-3 text-sm text-slate-600 md:grid-cols-4">
            {['Tải file mẫu Excel', 'Tải file lên — hệ thống kiểm tra và hiển thị bản xem trước', 'Xác nhận — tạo Block, tầng, khu vực còn thiếu và các vị trí', 'Có thể hoàn tác nếu vị trí chưa có dữ liệu nghiệm thu'].map((s, i) => (
              <li key={s} className="flex gap-2 rounded-md bg-slate-50 p-3">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-semibold text-white">{i + 1}</span>
                {s}
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={() => downloadFile(`/projects/${projectId}/imports/template`).catch(toast.error)}>
              Tải file mẫu
            </Button>
            <Button icon={<Upload className="h-4 w-4" />} loading={upload.isPending} onClick={() => fileRef.current?.click()}>
              Chọn file .xlsx để kiểm tra
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) upload.mutate(f);
                e.target.value = '';
              }}
            />
          </div>
        </Card>
      )}

      {preview && (
        <Card
          title={
            <span className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-emerald-600" /> Xem trước: {preview.fileName}
            </span>
          }
          actions={
            <>
              <Button variant="secondary" size="sm" onClick={() => setPreview(null)}>Huỷ</Button>
              <Button size="sm" loading={commit.isPending} disabled={preview.summary.valid === 0} onClick={() => commit.mutate()}>
                Xác nhận nhập {preview.summary.valid} vị trí
              </Button>
            </>
          }
          bodyClassName="p-0"
        >
          <div className="grid gap-3 border-b border-slate-200 p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <div className="text-xs text-slate-500">Số dòng trong file</div>
              <div className="text-lg font-semibold tabular-nums">{preview.totalRows}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Vị trí hợp lệ sẽ tạo</div>
              <div className="text-lg font-semibold tabular-nums text-emerald-700">{preview.summary.valid}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Dòng lỗi (bỏ qua)</div>
              <div className="text-lg font-semibold tabular-nums text-red-700">{preview.summary.errorRows}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Trùng mã (bỏ qua)</div>
              <div className="text-lg font-semibold tabular-nums text-amber-700">{preview.summary.duplicate}</div>
            </div>
            {(preview.summary.newBlocks.length > 0 || preview.summary.newFloors.length > 0 || preview.summary.newAreas.length > 0 || preview.summary.newProductTypes.length > 0) && (
              <div className="rounded-md bg-blue-50 p-3 text-xs text-blue-800 sm:col-span-2 lg:col-span-4">
                Sẽ tạo mới: {preview.summary.newBlocks.length} Block, {preview.summary.newFloors.length} tầng, {preview.summary.newAreas.length} khu vực,{' '}
                {preview.summary.newProductTypes.length} mã sản phẩm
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

      <Card title="Lịch sử nhập" bodyClassName="p-0">
        {importsQ.isLoading && <Spinner />}
        <ErrorBox error={importsQ.error} />
        {importsQ.data?.items.length === 0 && <EmptyState title="Chưa có lần nhập nào" />}
        {!!importsQ.data?.items.length && (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Thời điểm</th>
                  <th>Người nhập</th>
                  <th>File</th>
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
                      {r.status === 'COMPLETED' ? (
                        <Link className="text-brand-700 hover:underline" to={`/project?tab=positions&importId=${r.id}`}>{r.createdRows}</Link>
                      ) : (
                        r.createdRows
                      )}
                    </td>
                    <td className="text-right tabular-nums">{r.errorRows}</td>
                    <td className="text-right tabular-nums">{r.duplicateRows}</td>
                    <td>
                      {r.status === 'COMPLETED' ? (
                        <Badge tone="green">Đã nhập</Badge>
                      ) : (
                        <span title={`${r.undoneByName ?? ''} ${fmtDateTime(r.undoneAt)}`}>
                          <Badge tone="gray">Đã hoàn tác</Badge>
                        </span>
                      )}
                    </td>
                    {editable && (
                      <td className="text-right">
                        {r.status === 'COMPLETED' && (
                          <Button variant="ghost" size="sm" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => setUndo(r)}>
                            Hoàn tác
                          </Button>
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
        title="Hoàn tác lần nhập"
        message={`Xoá ${undo?.createdRows} vị trí đã tạo từ file "${undo?.fileName}"? Chỉ thực hiện được khi các vị trí chưa có dữ liệu nghiệm thu.`}
        danger
        confirmLabel="Hoàn tác"
        loading={undoM.isPending}
        onConfirm={() => undo && undoM.mutate(undo.id)}
        onClose={() => setUndo(null)}
      />
    </div>
  );
}
