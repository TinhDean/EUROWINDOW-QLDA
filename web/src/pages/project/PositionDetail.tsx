import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useProject } from '../../lib/project';
import { useToast } from '../../components/Toast';
import { Badge, Button, Card, ConfirmDialog, ErrorBox, Field, Modal, PageHeader, Spinner, StatusBadge } from '../../components/ui';
import { AttachmentsPanel } from '../../components/Attachments';
import { CONSTRUCTION_STATUS, DEFECT_STATUS, QUALITY_STATUS, ROLE_LABELS, ROUND_RESULT, SEVERITY_TONE, SIGN_STATUS, SITE_STATUS, STAGE, fmtDateTime, progressLabel, type StatusDef } from '../../lib/labels';
import { DefectFormModal } from '../../components/DefectForm';
import type { DefectItem, HistoryItem, Position } from '../../lib/types';

const FIELD_LABEL: Record<string, string> = {
  siteStatus: 'Mặt bằng',
  constructionStatus: 'Thi công',
  qualityStatus: 'Chất lượng',
  signStatus: 'Biên bản',
};

export { RoundsTimeline };
const FIELD_MAP: Record<string, Record<string, StatusDef>> = {
  siteStatus: SITE_STATUS,
  constructionStatus: CONSTRUCTION_STATUS,
  qualityStatus: QUALITY_STATUS,
  signStatus: SIGN_STATUS,
};

export function PositionDetailPage() {
  const { id } = useParams();
  const { projectId, can } = useProject();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [change, setChange] = useState<{ field: 'siteStatus' | 'constructionStatus'; to: string; note: string } | null>(null);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const q = useQuery({
    queryKey: ['position', projectId, id],
    queryFn: () => api.get<{ position: Position; history: HistoryItem[] }>(`/projects/${projectId}/positions/${id}`),
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['position', projectId, id] });
    qc.invalidateQueries({ queryKey: ['positions', projectId] });
    qc.invalidateQueries({ queryKey: ['stats', projectId] });
  };

  const statusM = useMutation({
    mutationFn: () => api.post(`/projects/${projectId}/positions/${id}/status`, change),
    onSuccess: () => {
      toast.success('Đã cập nhật trạng thái');
      setChange(null);
      invalidate();
    },
    onError: toast.error,
  });
  const qualityM = useMutation({
    mutationFn: (body: { action: string; reason?: string }) => api.post(`/projects/${projectId}/positions/${id}/quality`, body),
    onSuccess: () => {
      toast.success('Đã cập nhật trạng thái chất lượng');
      invalidate();
    },
    onError: (e) => toast.error(e instanceof ApiError && e.missing?.length ? `${e.message}: ${e.missing.map((m) => m.message).join('; ')}` : e),
  });
  const deleteM = useMutation({
    mutationFn: () => api.del(`/projects/${projectId}/positions/${id}`),
    onSuccess: () => {
      toast.success('Đã xoá vị trí');
      invalidate();
      navigate('/project?tab=positions');
    },
    onError: (e) => {
      toast.error(e);
      setDeleting(false);
    },
  });

  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBox error={q.error} />;
  const { position: p, history } = q.data!;
  const prog = progressLabel(p);
  const canStatus = can('SITE_STATUS_UPDATE');

  return (
    <div>
      <Link to="/project?tab=positions" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
        <ArrowLeft className="h-4 w-4" /> Danh sách vị trí
      </Link>
      <PageHeader
        title={`Vị trí ${p.code}`}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            Block {p.block.code} · {p.floor.name} · Khu vực {p.area.code} {p.axis && `· Trục ${p.axis}`} · {p.productType.code} ({p.productType.workItem.name})
            <Badge tone={prog.tone}>{prog.label}</Badge>
          </span>
        }
        actions={
          can('PROJECT_STRUCTURE') && (
            <>
              <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>Sửa thông tin</Button>
              <Button variant="ghost" size="sm" onClick={() => setDeleting(true)}>Xoá</Button>
            </>
          )
        }
      />

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          <Card title="Ba nhóm trạng thái (tách biệt)">
            <div className="grid gap-4 sm:grid-cols-2">
              <StatusBlock
                title="Trạng thái mặt bằng (công đoạn 1)"
                map={SITE_STATUS}
                value={p.siteStatus}
                onChange={canStatus ? (to) => setChange({ field: 'siteStatus', to, note: '' }) : undefined}
              />
              <StatusBlock
                title="Trạng thái thi công"
                map={CONSTRUCTION_STATUS}
                value={p.constructionStatus}
                onChange={canStatus ? (to) => setChange({ field: 'constructionStatus', to, note: '' }) : undefined}
              />
              <div className="rounded-md border border-slate-200 p-3">
                <div className="mb-2 text-xs font-medium text-slate-500">Trạng thái chất lượng</div>
                <StatusBadge map={QUALITY_STATUS} value={p.qualityStatus} />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {p.qualityStatus === 'NOT_INSPECTED' && can('CHECKLIST_FILL') && (
                    <Button size="sm" disabled={p.constructionStatus !== 'INSTALLED'} title={p.constructionStatus !== 'INSTALLED' ? 'Cần thi công Đã lắp đặt' : undefined} onClick={() => qualityM.mutate({ action: 'REQUEST_INTERNAL' })}>
                      Yêu cầu nghiệm thu nội bộ
                    </Button>
                  )}
                  {p.qualityStatus !== 'NOT_INSPECTED' && can('STATUS_CORRECTION') && (
                    <Button size="sm" variant="ghost" onClick={() => { const reason = window.prompt('Lý do sửa nhầm (quay về trạng thái chất lượng trước)?'); if (reason) qualityM.mutate({ action: 'CORRECT', reason }); }}>
                      Sửa nhầm
                    </Button>
                  )}
                </div>
                <p className="mt-2 text-xs text-slate-400">Các bước tiếp theo cập nhật qua phiếu nghiệm thu lắp đặt.</p>
              </div>
              <StatusBlock title="Trạng thái ký biên bản" map={SIGN_STATUS} value={p.signStatus} note="Cập nhật theo chữ ký trên biên bản nghiệm thu" />
            </div>
            <p className="mt-4 text-xs text-slate-500">
              “Hoàn thành” chỉ hiển thị khi thi công Đã lắp đặt, chất lượng Đạt nghiệm thu TVGS và biên bản Đã ký đủ các bên.
            </p>
          </Card>

          <Card title="Ảnh và file hiện trường">
            <AttachmentsPanel entityType="position" entityId={p.id} kinds={['BEFORE', 'DURING', 'AFTER', 'FIELD_TEST', 'OTHER']} />
          </Card>

          <PositionDefects positionId={p.id} positionCode={p.code} />
          <RoundsTimeline positionId={p.id} />
        </div>

        <div className="space-y-5">
          <Card title="Thông tin vị trí">
            <dl className="space-y-2 text-sm">
              <Info label="Mã vị trí" value={p.code} />
              <Info label="Mã sản phẩm" value={`${p.productType.code} — ${p.productType.workItem.name}`} />
              <Info label="Trục" value={p.axis} />
              <Info label="Số thứ tự" value={p.seq?.toString()} />
              <Info label="Kích thước thiết kế" value={p.designSize} />
              <Info label="Bản vẽ tham chiếu" value={p.drawingRef} />
              <Info label="Ghi chú" value={p.note} />
              <Info label="Nguồn" value={p.import ? `Nhập Excel: ${p.import.fileName}` : 'Tạo thủ công'} />
              <Info label="Cập nhật lần cuối" value={fmtDateTime(p.updatedAt)} />
            </dl>
          </Card>
          <Card title="Lịch sử trạng thái">
            {history.length === 0 ? (
              <p className="text-sm text-slate-500">Chưa có thay đổi trạng thái.</p>
            ) : (
              <ol className="relative space-y-4 border-l border-slate-200 pl-4">
                {history.map((h) => (
                  <li key={h.id} className="text-sm">
                    <span className="absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full border-2 border-white bg-brand-500" />
                    <div className="font-medium text-slate-800">
                      {FIELD_LABEL[h.field] ?? h.field}: {FIELD_MAP[h.field]?.[h.fromStatus ?? '']?.label ?? h.fromStatus ?? '—'} → {FIELD_MAP[h.field]?.[h.toStatus]?.label ?? h.toStatus}
                      {h.isCorrection && <Badge tone="amber" className="ml-1">Sửa nhầm</Badge>}
                    </div>
                    <div className="text-xs text-slate-500">
                      {h.userName} ({ROLE_LABELS[h.role ?? ''] ?? h.role}) · {fmtDateTime(h.createdAt)}
                    </div>
                    {h.note && <div className="mt-0.5 text-xs text-slate-600">{h.note}</div>}
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      </div>

      <Modal
        open={!!change}
        onClose={() => setChange(null)}
        title="Cập nhật trạng thái"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setChange(null)}>Huỷ bỏ</Button>
            <Button loading={statusM.isPending} onClick={() => statusM.mutate()}>Xác nhận</Button>
          </>
        }
      >
        {change && (
          <div className="space-y-3 text-sm">
            <p>
              {FIELD_LABEL[change.field]}: <StatusBadge map={FIELD_MAP[change.field]} value={p[change.field]} /> → <StatusBadge map={FIELD_MAP[change.field]} value={change.to} />
            </p>
            <Field label="Ghi chú">
              <textarea className="input" value={change.note} onChange={(e) => setChange({ ...change, note: e.target.value })} />
            </Field>
          </div>
        )}
      </Modal>
      {editing && <EditPositionModal position={p} onClose={() => setEditing(false)} onSaved={invalidate} />}
      <ConfirmDialog
        open={deleting}
        title="Xoá vị trí"
        message={`Xoá vị trí ${p.code}? Chỉ xoá được khi vị trí chưa có dữ liệu nghiệm thu, ảnh hay lịch sử trạng thái.`}
        danger
        confirmLabel="Xoá"
        loading={deleteM.isPending}
        onConfirm={() => deleteM.mutate()}
        onClose={() => setDeleting(false)}
      />
    </div>
  );
}

function Info({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="flex gap-3">
      <dt className="w-36 shrink-0 text-slate-500">{label}</dt>
      <dd className="min-w-0 break-words text-slate-800">{value || '—'}</dd>
    </div>
  );
}

function StatusBlock({ title, map, value, onChange, note }: { title: string; map: Record<string, StatusDef>; value: string; onChange?: (to: string) => void; note?: string }) {
  return (
    <div className="rounded-md border border-slate-200 p-3">
      <div className="mb-2 text-xs font-medium text-slate-500">{title}</div>
      <StatusBadge map={map} value={value} />
      {onChange && (
        <select className="input mt-2 py-1.5 text-xs" value="" onChange={(e) => e.target.value && onChange(e.target.value)} aria-label={`Đổi ${title}`}>
          <option value="">Chuyển sang...</option>
          {Object.entries(map)
            .filter(([k]) => k !== value)
            .map(([k, d]) => (
              <option key={k} value={k}>{d.label}</option>
            ))}
        </select>
      )}
      {note && <p className="mt-2 text-xs text-slate-400">{note}</p>}
    </div>
  );
}

function EditPositionModal({ position, onClose, onSaved }: { position: Position; onClose: () => void; onSaved: () => void }) {
  const { projectId } = useProject();
  const toast = useToast();
  const [f, setF] = useState({ axis: position.axis ?? '', designSize: position.designSize ?? '', drawingRef: position.drawingRef ?? '', note: position.note ?? '' });
  const save = useMutation({
    mutationFn: () => api.put(`/projects/${projectId}/positions/${position.id}`, f),
    onSuccess: () => {
      toast.success('Đã lưu');
      onSaved();
      onClose();
    },
    onError: toast.error,
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={`Sửa vị trí ${position.code}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Huỷ bỏ</Button>
          <Button loading={save.isPending} onClick={() => save.mutate()}>Lưu</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Trục">
          <input className="input" value={f.axis} onChange={(e) => setF({ ...f, axis: e.target.value })} />
        </Field>
        <Field label="Kích thước thiết kế">
          <input className="input" value={f.designSize} onChange={(e) => setF({ ...f, designSize: e.target.value })} />
        </Field>
        <Field label="Bản vẽ tham chiếu" className="sm:col-span-2">
          <input className="input" value={f.drawingRef} onChange={(e) => setF({ ...f, drawingRef: e.target.value })} />
        </Field>
        <Field label="Ghi chú" className="sm:col-span-2">
          <textarea className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

/** Dòng thời gian các lần kiểm tra của vị trí, qua mọi phiếu và công đoạn. */
function RoundsTimeline({ positionId }: { positionId: string }) {
  const { projectId } = useProject();
  const q = useQuery({
    queryKey: ['position-rounds', projectId, positionId],
    queryFn: () =>
      api.get<{ items: { id: string; roundNo: number; kind: string; result: string; createdAt: string; concludedAt?: string | null; concludedByName?: string | null; note?: string | null; fixNote?: string | null; failedItems: number; inspection: { id: string; code: string; stage: string; voidedAt?: string | null } }[] }>(
        `/projects/${projectId}/positions/${positionId}/rounds`,
      ),
  });
  return (
    <Card title="Các lần kiểm tra (nghiệm thu lắp đặt)">
      {q.isLoading && <Spinner />}
      {q.data?.items.length === 0 && <p className="text-sm text-slate-500">Chưa có lần kiểm tra nào. Lỗi chi tiết và lô vật tư đã lắp hiển thị ở giai đoạn 5 và giai đoạn sau.</p>}
      <ol className="relative space-y-3 border-l border-slate-200 pl-4">
        {q.data?.items.map((r) => (
          <li key={r.id} className="text-sm">
            <span className={`absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full border-2 border-white ${r.result === 'PASS' ? 'bg-emerald-500' : r.result === 'FAIL' ? 'bg-red-500' : 'bg-blue-500'}`} />
            <div className="flex flex-wrap items-center gap-2">
              <Link to={`/inspections/installation/${r.inspection.id}`} className="font-semibold text-brand-700 hover:underline">{r.inspection.code}</Link>
              <StatusBadge map={STAGE} value={r.inspection.stage} />
              <span>{r.kind === 'SUPERVISOR' ? 'Kết quả TVGS' : `Lần ${r.roundNo}`}</span>
              <StatusBadge map={ROUND_RESULT} value={r.result} />
              {r.failedItems > 0 && <span className="text-xs text-red-600">{r.failedItems} tiêu chí không đạt</span>}
              {r.inspection.voidedAt && <Badge tone="gray">Phiếu đã huỷ</Badge>}
            </div>
            <div className="text-xs text-slate-500">{r.concludedByName ? `${r.concludedByName} · ${fmtDateTime(r.concludedAt)}` : `Tạo ${fmtDateTime(r.createdAt)}`}</div>
            {r.note && <div className="text-xs text-slate-600">{r.note}</div>}
            {r.fixNote && <div className="text-xs text-amber-700">Khắc phục: {r.fixNote}</div>}
          </li>
        ))}
      </ol>
    </Card>
  );
}

/** Lỗi của vị trí (mọi trạng thái) + ghi lỗi trực tiếp. */
function PositionDefects({ positionId, positionCode }: { positionId: string; positionCode: string }) {
  const { projectId, can } = useProject();
  const [adding, setAdding] = useState(false);
  const q = useQuery({
    queryKey: ['defects', projectId, 'position', positionId],
    queryFn: () => api.get<{ items: DefectItem[]; total: number }>(`/projects/${projectId}/defects`, { positionId, pageSize: 100 }),
  });
  const open = q.data?.items.filter((d) => !['CLOSED', 'VOIDED'].includes(d.status)).length ?? 0;
  return (
    <Card title={`Lỗi (${q.data?.total ?? 0}, đang mở ${open})`} actions={can('DEFECT_CREATE') && <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>Ghi lỗi</Button>}>
      {q.data?.items.length === 0 && <p className="text-sm text-slate-500">Chưa có lỗi.</p>}
      <ul className="divide-y divide-slate-100">
        {q.data?.items.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center gap-2 py-1.5 text-sm">
            <Link to={`/defects/${d.id}`} className="font-semibold text-brand-700 hover:underline">{d.code}</Link>
            <Badge tone={SEVERITY_TONE[d.severity.code] ?? 'gray'}>{d.severity.name}</Badge>
            <StatusBadge map={DEFECT_STATUS} value={d.status} />
            {d.overdue && <Badge tone="red">Quá hạn</Badge>}
            <span className="min-w-0 flex-1 truncate text-slate-600">{d.description}</span>
            <span className="text-xs text-slate-500">hạn {fmtDateTime(d.dueDate).slice(0, 10)}</span>
          </li>
        ))}
      </ul>
      {adding && <DefectFormModal defaults={{ positionId, positionLabel: positionCode }} onClose={() => setAdding(false)} />}
    </Card>
  );
}
