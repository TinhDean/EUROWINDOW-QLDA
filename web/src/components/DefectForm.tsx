import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useProject } from '../lib/project';
import { useToast } from './Toast';
import { Button, Field, MissingList, Modal } from './ui';
import { DEFECT_SOURCE } from '../lib/labels';
import type { Category, Org } from '../lib/types';

export interface DefectDefaults {
  positionId?: string;
  positionIds?: string[];
  positionLabel?: string;
  roundId?: string;
  templateItemId?: string;
  source?: string;
  description?: string;
  measuredValue?: number | null;
}

/**
 * Ghi nhận lỗi (mục 7.1). Bắt buộc: vị trí, mô tả, mức độ, ít nhất một ảnh (chụp trực tiếp trên điện thoại).
 * Dùng cho: tiêu chí không đạt trong phiếu, yêu cầu của tư vấn, trang vị trí, trang quản lý lỗi, tạo hàng loạt.
 */
export function DefectFormModal({ defaults, onClose, onCreated }: { defaults: DefectDefaults; onClose: () => void; onCreated?: (ids: string[]) => void }) {
  const { projectId, project, can } = useProject();
  const qc = useQueryClient();
  const toast = useToast();
  const camRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const sevQ = useQuery({ queryKey: ['categories', 'DEFECT_SEVERITY'], queryFn: () => api.get<{ items: Category[] }>('/categories', { type: 'DEFECT_SEVERITY', active: true }) });
  const typeQ = useQuery({ queryKey: ['categories', 'DEFECT_TYPE'], queryFn: () => api.get<{ items: Category[] }>('/categories', { type: 'DEFECT_TYPE', active: true }) });
  const orgQ = useQuery({ queryKey: ['organizations'], queryFn: () => api.get<{ items: Org[] }>('/organizations') });
  const memQ = useQuery({ queryKey: ['members', projectId], queryFn: () => api.get<{ items: { active: boolean; role: string; user: { id: string; fullName: string } }[] }>(`/projects/${projectId}/members`) });
  const [f, setF] = useState({
    source: defaults.source ?? 'INTERNAL',
    severityId: '',
    typeId: '',
    description: defaults.description ?? '',
    locationNote: '',
    measuredValue: defaults.measuredValue?.toString() ?? '',
    cause: '',
    responsibleOrgId: '',
    responsibleText: '',
    assigneeId: '',
    dueDate: '',
    blocksSubmission: false,
  });
  const [files, setFiles] = useState<File[]>([]);
  const [err, setErr] = useState<ApiError | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((s) => ({ ...s, [k]: e.target.value }));
  const severity = sevQ.data?.items.find((s) => s.id === f.severityId);
  const critical = severity?.code === 'CRITICAL';
  const dueDays = severity ? (project?.defectDueDays ?? {})[severity.code] : undefined;
  const canAssign = can('DEFECT_ASSIGN');

  const save = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append(
        'payload',
        JSON.stringify({
          positionId: defaults.positionId,
          positionIds: defaults.positionIds,
          roundId: defaults.roundId,
          templateItemId: defaults.templateItemId,
          source: f.source,
          severityId: f.severityId || undefined,
          typeId: f.typeId,
          description: f.description,
          locationNote: f.locationNote,
          measuredValue: f.measuredValue === '' ? null : Number(f.measuredValue),
          cause: f.cause,
          ...(canAssign ? { responsibleOrgId: f.responsibleOrgId, responsibleText: f.responsibleText, assigneeId: f.assigneeId, dueDate: f.dueDate || undefined } : {}),
          ...(f.blocksSubmission ? { blocksSubmission: true } : {}),
        }),
      );
      files.forEach((x) => fd.append('files', x));
      return api.upload<{ id?: string; code?: string; items?: { id: string }[]; count?: number }>(`/projects/${projectId}/defects`, fd);
    },
    onSuccess: (r) => {
      toast.success(r.count ? `Đã ghi nhận ${r.count} lỗi` : `Đã ghi nhận lỗi ${r.code}`);
      ['defects', 'installation-inspection', 'stats', 'position', 'positions'].forEach((k) => qc.invalidateQueries({ queryKey: [k, projectId] }));
      onCreated?.(r.items ? r.items.map((x) => x.id) : [r.id!]);
      onClose();
    },
    onError: (e) => (e instanceof ApiError && e.missing ? setErr(e) : toast.error(e)),
  });

  const target = defaults.positionIds?.length ? `${defaults.positionIds.length} vị trí` : defaults.positionLabel ?? '';
  return (
    <Modal
      open
      onClose={onClose}
      title={`Ghi nhận lỗi${target ? ` — ${target}` : ''}`}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Huỷ bỏ</Button>
          <Button variant="danger" loading={save.isPending} onClick={() => { setErr(null); save.mutate(); }}>Ghi nhận lỗi</Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Mức độ" required>
            <select className="input" value={f.severityId} onChange={set('severityId')}>
              <option value="">— Chọn —</option>
              {sevQ.data?.items.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Loại lỗi">
            <select className="input" value={f.typeId} onChange={set('typeId')}>
              <option value="">— Chọn —</option>
              {typeQ.data?.items.map((t) => <option key={t.id} value={t.id}>{t.groupName ? `${t.groupName} · ` : ''}{t.name}</option>)}
            </select>
          </Field>
          <Field label="Nguồn phát hiện">
            <select className="input" value={f.source} onChange={set('source')} disabled={!!defaults.source}>
              {Object.entries(DEFECT_SOURCE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </Field>
        </div>
        {severity && (
          <p className="text-xs text-slate-500">
            {critical ? 'Mức Nghiêm trọng: tự bật "Chặn trình tư vấn" cho vị trí. ' : ''}
            Hạn khắc phục mặc định: {dueDays != null ? `${dueDays} ngày (cấu hình dự án)` : 'dự án chưa cấu hình — nhập hạn khi giao việc'}.
          </p>
        )}
        <Field label="Mô tả lỗi" required><textarea className="input" value={f.description} onChange={set('description')} autoFocus /></Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Điểm lỗi trên sản phẩm" className="sm:col-span-2"><input className="input" value={f.locationNote} onChange={set('locationNote')} placeholder="Ví dụ: góc trên bên trái, cánh phải" /></Field>
          <Field label="Giá trị đo thực tế"><input type="number" step="any" className="input" value={f.measuredValue} onChange={set('measuredValue')} /></Field>
        </div>
        <Field label="Nguyên nhân"><input className="input" value={f.cause} onChange={set('cause')} /></Field>
        {canAssign && (
          <div className="grid gap-3 rounded-md bg-slate-50 p-3 sm:grid-cols-2">
            <span className="text-xs font-semibold text-slate-500 sm:col-span-2">Giao việc (có thể làm sau)</span>
            <Field label="Đơn vị chịu trách nhiệm">
              <select className="input" value={f.responsibleOrgId} onChange={set('responsibleOrgId')}>
                <option value="">— Chọn —</option>
                {orgQ.data?.items.filter((o) => ['INSTALLATION_TEAM', 'SUPPLIER', 'GENERAL_CONTRACTOR', 'OTHER'].includes(o.type)).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </Field>
            <Field label="Hoặc ghi tên đơn vị"><input className="input" value={f.responsibleText} onChange={set('responsibleText')} placeholder="Bên xây dựng..." /></Field>
            <Field label="Người phụ trách xử lý">
              <select className="input" value={f.assigneeId} onChange={set('assigneeId')}>
                <option value="">— Chọn —</option>
                {memQ.data?.items.filter((m) => m.active).map((m) => <option key={m.user.id} value={m.user.id}>{m.user.fullName}</option>)}
              </select>
            </Field>
            <Field label="Hạn khắc phục" hint="Để trống: theo mức độ"><input type="date" className="input" value={f.dueDate} onChange={set('dueDate')} /></Field>
          </div>
        )}
        {!critical && can('DEFECT_RECHECK_CLOSE') && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={f.blocksSubmission} onChange={(e) => setF({ ...f, blocksSubmission: e.target.checked })} /> Chặn trình tư vấn cho vị trí khi lỗi chưa đóng
          </label>
        )}
        <div>
          <div className="label">Ảnh lỗi <span className="text-red-600">*</span> (tự ghi thời gian chụp)</div>
          <div className="flex flex-wrap items-center gap-2">
            <Button icon={<Camera className="h-4 w-4" />} onClick={() => camRef.current?.click()}>Chụp ảnh</Button>
            <Button variant="secondary" onClick={() => fileRef.current?.click()}>Chọn file</Button>
            <input ref={camRef} type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => { setFiles((s) => [...s, ...Array.from(e.target.files ?? [])]); e.target.value = ''; }} />
            <input ref={fileRef} type="file" accept="image/*,.pdf" multiple className="hidden" onChange={(e) => { setFiles((s) => [...s, ...Array.from(e.target.files ?? [])]); e.target.value = ''; }} />
            {files.map((x, i) => (
              <span key={i} className="flex items-center gap-1 rounded bg-slate-100 px-2 py-1 text-xs">
                {x.name}
                <button onClick={() => setFiles((s) => s.filter((_, j) => j !== i))} aria-label="Bỏ ảnh"><X className="h-3 w-3" /></button>
              </span>
            ))}
          </div>
        </div>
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
