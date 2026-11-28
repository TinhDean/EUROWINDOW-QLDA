import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, Download, Eye, FileText, Paperclip, Trash2 } from 'lucide-react';
import { api, downloadFile, fetchBlob } from '../lib/api';
import { useProject } from '../lib/project';
import { useAuth } from '../lib/auth';
import { useToast } from './Toast';
import { Button, ConfirmDialog, EmptyState, Field, Modal, Spinner } from './ui';
import { ATTACHMENT_KINDS, fmtDateTime, fmtSize } from '../lib/labels';
import type { Attachment } from '../lib/types';

/** Nén ảnh lớn trước khi tải lên (cạnh dài tối đa 2000px, JPEG 85%). */
async function compressImage(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/heic' || file.size < 800 * 1024) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, '.jpg'), { type: 'image/jpeg', lastModified: file.lastModified });
  } catch {
    return file;
  }
}

function getPosition(): Promise<GeolocationPosition | null> {
  if (!('geolocation' in navigator)) return Promise.resolve(null);
  return new Promise((resolve) => navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), { timeout: 5000, maximumAge: 60000 }));
}

export function AttachmentsPanel({ entityType, entityId, kinds, canUpload = true }: { entityType: string; entityId: string; kinds: string[]; canUpload?: boolean }) {
  const { projectId, can } = useProject();
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState(kinds[0]);
  const [preview, setPreview] = useState<{ url: string; att: Attachment } | null>(null);
  const [voiding, setVoiding] = useState<Attachment | null>(null);
  const [reason, setReason] = useState('');
  const key = ['attachments', projectId, entityType, entityId];

  const listQ = useQuery({ queryKey: key, queryFn: () => api.get<{ items: Attachment[] }>(`/projects/${projectId}/attachments`, { entityType, entityId }) });

  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      const [pos, compressed] = await Promise.all([getPosition(), Promise.all(files.map(compressImage))]);
      const fd = new FormData();
      fd.append('entityType', entityType);
      fd.append('entityId', entityId);
      fd.append('kind', kind);
      fd.append('takenAt', new Date(files[0].lastModified || Date.now()).toISOString());
      if (pos) {
        fd.append('gpsLat', String(pos.coords.latitude));
        fd.append('gpsLng', String(pos.coords.longitude));
      }
      compressed.forEach((f) => fd.append('files', f));
      return api.upload<{ items: Attachment[] }>(`/projects/${projectId}/attachments`, fd);
    },
    onSuccess: (r) => {
      toast.success(`Đã tải lên ${r.items.length} file`);
      qc.invalidateQueries({ queryKey: key });
    },
    onError: toast.error,
  });

  const voidM = useMutation({
    mutationFn: () => api.post(`/projects/${projectId}/attachments/${voiding!.id}/void`, { reason }),
    onSuccess: () => {
      toast.success('Đã huỷ file');
      qc.invalidateQueries({ queryKey: key });
      setVoiding(null);
      setReason('');
    },
    onError: toast.error,
  });

  const openPreview = async (att: Attachment) => {
    try {
      const { blob } = await fetchBlob(`/projects/${projectId}/attachments/${att.id}/download?inline=1`);
      setPreview({ url: URL.createObjectURL(blob), att });
    } catch (e) {
      toast.error(e);
    }
  };
  const closePreview = () => {
    if (preview) URL.revokeObjectURL(preview.url);
    setPreview(null);
  };

  const onFiles = (list: FileList | null) => {
    if (list?.length) upload.mutate(Array.from(list));
  };
  const items = listQ.data?.items ?? [];

  return (
    <div>
      {canUpload && can('UPLOAD') && (
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <Field label="Loại" className="w-44">
            <select className="input py-1.5" value={kind} onChange={(e) => setKind(e.target.value)}>
              {kinds.map((k) => (
                <option key={k} value={k}>{ATTACHMENT_KINDS[k]}</option>
              ))}
            </select>
          </Field>
          <Button icon={<Camera className="h-4 w-4" />} loading={upload.isPending} onClick={() => cameraRef.current?.click()}>
            Chụp ảnh
          </Button>
          <Button variant="secondary" icon={<Paperclip className="h-4 w-4" />} disabled={upload.isPending} onClick={() => fileRef.current?.click()}>
            Chọn file
          </Button>
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
          <input ref={fileRef} type="file" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,image/*" className="hidden" onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
        </div>
      )}
      {listQ.isLoading && <Spinner />}
      {listQ.data && items.length === 0 && <EmptyState title="Chưa có file" />}
      {items.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
          {items.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
              <FileText className="h-4 w-4 shrink-0 text-slate-400" />
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium text-slate-800" title={a.fileName}>{a.fileName}</div>
                <div className="text-xs text-slate-500">
                  {ATTACHMENT_KINDS[a.kind] ?? a.kind} · {fmtSize(a.size)} · chụp/tải {fmtDateTime(a.takenAt ?? a.createdAt)}
                  {a.gpsLat != null && ` · GPS ${a.gpsLat.toFixed(5)}, ${a.gpsLng?.toFixed(5)}`}
                </div>
              </div>
              <div className="flex items-center gap-1">
                {(a.mimeType === 'application/pdf' || a.mimeType.startsWith('image/')) && (
                  <button className="rounded p-1.5 text-slate-500 hover:bg-slate-100" title="Xem trước" onClick={() => openPreview(a)}>
                    <Eye className="h-4 w-4" />
                  </button>
                )}
                <button className="rounded p-1.5 text-slate-500 hover:bg-slate-100" title="Tải xuống" onClick={() => downloadFile(`/projects/${projectId}/attachments/${a.id}/download`).catch(toast.error)}>
                  <Download className="h-4 w-4" />
                </button>
                {(a.createdById === user?.id || can('VOID_SIGNED')) && (
                  <button className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-red-600" title="Huỷ file" onClick={() => setVoiding(a)}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <Modal open={!!preview} onClose={closePreview} title={preview?.att.fileName ?? ''} size="xl">
        {preview &&
          (preview.att.mimeType === 'application/pdf' ? (
            <iframe src={preview.url} title={preview.att.fileName} className="h-[75vh] w-full rounded border" />
          ) : (
            <img src={preview.url} alt={preview.att.fileName} className="mx-auto max-h-[75vh] object-contain" />
          ))}
      </Modal>
      <ConfirmDialog
        open={!!voiding}
        title="Huỷ file"
        message="File là minh chứng nên không bị xoá khỏi hệ thống, chỉ đánh dấu huỷ kèm lý do."
        danger
        confirmLabel="Huỷ file"
        loading={voidM.isPending}
        onConfirm={() => voidM.mutate()}
        onClose={() => setVoiding(null)}
      >
        <Field label="Lý do huỷ" required className="mt-3">
          <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </ConfirmDialog>
    </div>
  );
}
