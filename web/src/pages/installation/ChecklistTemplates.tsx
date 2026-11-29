import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import { api, ApiError } from '../../lib/api';
import { useProject } from '../../lib/project';
import { useToast } from '../../components/Toast';
import { Badge, Button, Card, EmptyState, ErrorBox, Field, MissingList, Modal, Spinner, StatusBadge } from '../../components/ui';
import { DOC_STATUS, RESULT_TYPE, STAGE } from '../../lib/labels';
import type { Category, ChecklistItemTemplate, ChecklistTemplate } from '../../lib/types';

/**
 * Checklist mẫu theo hạng mục × công đoạn (mục 6.3). Không có dung sai mặc định;
 * mỗi tiêu chí bắt buộc có nguồn: hồ sơ Đã ký duyệt (bản vẽ, chỉ dẫn kỹ thuật, biện pháp, tiêu chuẩn) + điều mục.
 */
export function ChecklistTemplatesPanel() {
  const { projectId, project, can } = useProject();
  const editable = can('CONFIG_CATALOG');
  const [edit, setEdit] = useState<Partial<ChecklistTemplate> | null>(null);
  const [showAll, setShowAll] = useState(false);
  const listQ = useQuery({
    queryKey: ['checklist-templates', projectId, showAll],
    queryFn: () => api.get<{ items: ChecklistTemplate[] }>(`/projects/${projectId}/checklist-templates`, { all: showAll }),
    enabled: !!projectId,
  });
  const items = listQ.data?.items ?? [];

  return (
    <Card
      title={`Checklist mẫu — dự án ${project?.code ?? ''}`}
      actions={
        <>
          <label className="flex items-center gap-1.5 text-xs text-slate-600">
            <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Hiện cả phiên bản cũ
          </label>
          {editable && <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setEdit({ stage: 'INTERNAL', items: [] })}>Thêm checklist</Button>}
        </>
      }
      bodyClassName="p-0"
    >
      <p className="border-b border-slate-200 px-4 py-2 text-xs text-slate-500">
        Hệ thống không có sẵn dung sai hay tiêu chuẩn. Giá trị yêu cầu và dung sai chỉ có khi người cấu hình nhập từ tài liệu dự án; mỗi tiêu chí phải ghi nguồn. Sửa
        checklist đã được phiếu dùng sẽ tạo phiên bản mới — phiếu cũ giữ nguyên phiên bản đã dùng.
        {!editable && ' Chỉ Admin / Trưởng bộ phận hồ sơ được cấu hình.'}
      </p>
      {listQ.isLoading && <Spinner />}
      <ErrorBox error={listQ.error} />
      {listQ.data && items.length === 0 && <EmptyState title="Chưa có checklist mẫu" description="Phải có checklist cho cặp hạng mục × công đoạn trước khi lập phiếu nghiệm thu lắp đặt." />}
      <ul className="divide-y divide-slate-200">
        {items.map((t) => (
          <li key={t.id} className={clsx('p-4', !t.active && 'bg-slate-50 opacity-70')}>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge map={STAGE} value={t.stage} />
              <span className="font-semibold text-slate-900">{t.name}</span>
              <span className="text-sm text-slate-500">· {t.workItem?.name} · phiên bản {t.version}</span>
              {!t.active && <Badge tone="gray">Ngừng dùng</Badge>}
              {!!t._count?.inspections && <span className="text-xs text-slate-500">{t._count.inspections} phiếu đã dùng</span>}
              {editable && t.active && (
                <Button size="sm" variant="secondary" className="ml-auto" onClick={() => setEdit(t)}>
                  Sửa
                </Button>
              )}
            </div>
            <div className="mt-2 overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Tiêu chí</th>
                    <th>Kiểu ghi</th>
                    <th>Yêu cầu / dung sai</th>
                    <th>Nguồn</th>
                    <th>Ảnh</th>
                    <th>Bắt buộc đạt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {t.items.map((i, idx) => (
                    <tr key={i.id}>
                      <td className="text-slate-500">{idx + 1}</td>
                      <td className="font-medium">{i.name}</td>
                      <td className="whitespace-nowrap text-slate-600">{RESULT_TYPE[i.resultType]}{i.unit ? ` (${i.unit})` : ''}</td>
                      <td className="whitespace-nowrap text-slate-600">{toleranceText(i)}</td>
                      <td className="min-w-[200px] text-xs">
                        {i.source ? (
                          <>
                            <span className="font-medium">{i.source.document.code} Rev.{i.source.revision}</span>
                            {i.source.status !== 'APPROVED' && <span className="ml-1"><StatusBadge map={DOC_STATUS} value={i.source.status} /></span>}
                            <div className="text-slate-500">{i.sourceClause}</div>
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>{i.photoRequired ? 'Bắt buộc' : '—'}</td>
                      <td>{i.mustPass ? 'Có' : 'Không'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </li>
        ))}
      </ul>
      {edit && <TemplateModal template={edit} onClose={() => setEdit(null)} />}
    </Card>
  );
}

export function toleranceText(i: Pick<ChecklistItemTemplate, 'resultType' | 'requiredValue' | 'toleranceMinus' | 'tolerancePlus' | 'unit' | 'valueNote'>) {
  if (i.resultType === 'PASS_FAIL') return '—';
  if (i.requiredValue == null) return i.valueNote ?? 'Chưa nhập (không gợi ý)';
  const tol = i.toleranceMinus != null || i.tolerancePlus != null ? ` (−${i.toleranceMinus ?? 0} / +${i.tolerancePlus ?? 0})` : '';
  return `${i.requiredValue}${i.unit ? ` ${i.unit}` : ''}${tol}`;
}

interface ItemDraft {
  name: string;
  resultType: 'PASS_FAIL' | 'MEASURE' | 'BOTH';
  unit: string;
  requiredValue: string;
  toleranceMinus: string;
  tolerancePlus: string;
  valueNote: string;
  sourceVersionId: string;
  sourceLabel: string;
  sourceClause: string;
  photoRequired: boolean;
  mustPass: boolean;
}
const toDraft = (i?: ChecklistItemTemplate): ItemDraft => ({
  name: i?.name ?? '',
  resultType: i?.resultType ?? 'PASS_FAIL',
  unit: i?.unit ?? '',
  requiredValue: i?.requiredValue?.toString() ?? '',
  toleranceMinus: i?.toleranceMinus?.toString() ?? '',
  tolerancePlus: i?.tolerancePlus?.toString() ?? '',
  valueNote: i?.valueNote ?? '',
  sourceVersionId: i?.sourceVersionId ?? '',
  sourceLabel: i?.source ? `${i.source.document.code} Rev.${i.source.revision}` : '',
  sourceClause: i?.sourceClause ?? '',
  photoRequired: i?.photoRequired ?? false,
  mustPass: i?.mustPass ?? true,
});
const num = (s: string) => (s.trim() === '' ? null : Number(s));

function TemplateModal({ template, onClose }: { template: Partial<ChecklistTemplate>; onClose: () => void }) {
  const { projectId } = useProject();
  const qc = useQueryClient();
  const toast = useToast();
  const wiQ = useQuery({ queryKey: ['categories', 'WORK_ITEM'], queryFn: () => api.get<{ items: Category[] }>('/categories', { type: 'WORK_ITEM' }) });
  const srcQ = useQuery({
    queryKey: ['approved-versions', projectId, 'criteria'],
    queryFn: () => api.get<{ items: { id: string; revision: string; document: { code: string; name: string; type: { name: string } } }[] }>(`/projects/${projectId}/approved-versions`, { typeCodes: 'SD,MS,SPEC,STD' }),
  });
  const [workItemId, setWorkItemId] = useState(template.workItemId ?? '');
  const [stage, setStage] = useState(template.stage ?? 'INTERNAL');
  const [name, setName] = useState(template.name ?? '');
  const [note, setNote] = useState(template.note ?? '');
  const [items, setItems] = useState<ItemDraft[]>(template.items?.length ? template.items.map(toDraft) : [toDraft()]);
  const [err, setErr] = useState<ApiError | null>(null);
  const setItem = (i: number, patch: Partial<ItemDraft>) => setItems((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, d: -1 | 1) => setItems((s) => {
    const n = [...s];
    const j = i + d;
    if (j < 0 || j >= n.length) return s;
    [n[i], n[j]] = [n[j], n[i]];
    return n;
  });

  const save = useMutation({
    mutationFn: () => {
      const body = {
        workItemId,
        stage,
        name,
        note,
        items: items.map((i) => ({
          name: i.name,
          resultType: i.resultType,
          unit: i.unit,
          requiredValue: num(i.requiredValue),
          toleranceMinus: num(i.toleranceMinus),
          tolerancePlus: num(i.tolerancePlus),
          valueNote: i.valueNote,
          sourceVersionId: i.sourceVersionId || null,
          sourceClause: i.sourceClause,
          photoRequired: i.photoRequired,
          mustPass: i.mustPass,
        })),
      };
      return template.id ? api.put<{ newVersion?: boolean; version: number }>(`/projects/${projectId}/checklist-templates/${template.id}`, body) : api.post<{ version: number }>(`/projects/${projectId}/checklist-templates`, body);
    },
    onSuccess: (r) => {
      toast.success('newVersion' in r && r.newVersion ? `Checklist đã được dùng — đã tạo phiên bản mới v${r.version}` : 'Đã lưu checklist');
      qc.invalidateQueries({ queryKey: ['checklist-templates', projectId] });
      onClose();
    },
    onError: (e) => (e instanceof ApiError && e.missing ? setErr(e) : toast.error(e)),
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={template.id ? `Sửa checklist "${template.name}" (v${template.version})` : 'Thêm checklist mẫu'}
      size="xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Huỷ bỏ</Button>
          <Button loading={save.isPending} onClick={() => { setErr(null); save.mutate(); }}>Lưu</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Hạng mục" required>
            <select className="input" value={workItemId} disabled={!!template.id} onChange={(e) => setWorkItemId(e.target.value)}>
              <option value="">— Chọn —</option>
              {wiQ.data?.items.filter((w) => w.active).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </Field>
          <Field label="Công đoạn" required>
            <select className="input" value={stage} disabled={!!template.id} onChange={(e) => setStage(e.target.value)}>
              {Object.entries(STAGE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </Field>
          <Field label="Tên checklist" required><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        </div>
        <Field label="Ghi chú"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {srcQ.data?.items.length === 0 && (
          <p className="rounded-md bg-amber-50 p-2 text-sm text-amber-800">Chưa có bản vẽ / chỉ dẫn kỹ thuật / biện pháp / tiêu chuẩn nào Đã ký duyệt để làm nguồn tiêu chí. Vào mục Hồ sơ trước.</p>
        )}
        <div className="space-y-3">
          {items.map((it, i) => (
            <div key={i} className="rounded-md border border-slate-200 p-3">
              <div className="mb-2 flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-500">Tiêu chí {i + 1}</span>
                <div className="ml-auto flex gap-1">
                  <button className="rounded p-1 text-slate-400 hover:text-slate-700" onClick={() => move(i, -1)} aria-label="Lên"><ArrowUp className="h-4 w-4" /></button>
                  <button className="rounded p-1 text-slate-400 hover:text-slate-700" onClick={() => move(i, 1)} aria-label="Xuống"><ArrowDown className="h-4 w-4" /></button>
                  <button className="rounded p-1 text-slate-400 hover:text-red-600" onClick={() => setItems((s) => s.filter((_, j) => j !== i))} aria-label="Xoá tiêu chí"><Trash2 className="h-4 w-4" /></button>
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-4">
                <Field label="Tên tiêu chí" required className="sm:col-span-2"><input className="input" value={it.name} onChange={(e) => setItem(i, { name: e.target.value })} placeholder="Ví dụ: Độ thẳng đứng khung" /></Field>
                <Field label="Kiểu ghi kết quả">
                  <select className="input" value={it.resultType} onChange={(e) => setItem(i, { resultType: e.target.value as ItemDraft['resultType'] })}>
                    {Object.entries(RESULT_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </Field>
                <Field label="Đơn vị đo"><input className="input" value={it.unit} onChange={(e) => setItem(i, { unit: e.target.value })} placeholder="mm, độ..." disabled={it.resultType === 'PASS_FAIL'} /></Field>
                {it.resultType !== 'PASS_FAIL' && (
                  <>
                    <Field label="Giá trị yêu cầu" hint="Từ tài liệu dự án; để trống = không gợi ý"><input type="number" step="any" className="input" value={it.requiredValue} onChange={(e) => setItem(i, { requiredValue: e.target.value })} /></Field>
                    <Field label="Dung sai âm (−)"><input type="number" step="any" min={0} className="input" value={it.toleranceMinus} onChange={(e) => setItem(i, { toleranceMinus: e.target.value })} /></Field>
                    <Field label="Dung sai dương (+)"><input type="number" step="any" min={0} className="input" value={it.tolerancePlus} onChange={(e) => setItem(i, { tolerancePlus: e.target.value })} /></Field>
                    <Field label="Ghi chú giá trị"><input className="input" value={it.valueNote} onChange={(e) => setItem(i, { valueNote: e.target.value })} placeholder="Theo kích thước thiết kế..." /></Field>
                  </>
                )}
                <Field label="Nguồn tiêu chí (hồ sơ Đã ký duyệt)" required className="sm:col-span-2">
                  <select className="input" value={it.sourceVersionId} onChange={(e) => setItem(i, { sourceVersionId: e.target.value })}>
                    <option value="">{it.sourceLabel ? `${it.sourceLabel} (hiện tại)` : '— Chọn hồ sơ —'}</option>
                    {srcQ.data?.items.map((v) => <option key={v.id} value={v.id}>{v.document.code} Rev.{v.revision} — {v.document.name} ({v.document.type.name})</option>)}
                  </select>
                </Field>
                <Field label="Điều, mục cụ thể" required className="sm:col-span-2"><input className="input" value={it.sourceClause} onChange={(e) => setItem(i, { sourceClause: e.target.value })} placeholder="Ví dụ: Mục 5.2.3" /></Field>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={it.photoRequired} onChange={(e) => setItem(i, { photoRequired: e.target.checked })} /> Bắt buộc chụp ảnh</label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={it.mustPass} onChange={(e) => setItem(i, { mustPass: e.target.checked })} /> Bắt buộc đạt để qua công đoạn</label>
              </div>
            </div>
          ))}
          <Button variant="secondary" size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setItems((s) => [...s, toDraft()])}>Thêm tiêu chí</Button>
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
