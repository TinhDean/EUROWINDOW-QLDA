import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { useProject } from '../../lib/project';
import { useAuth } from '../../lib/auth';
import { useToast } from '../../components/Toast';
import { Button, Field, Modal } from '../../components/ui';
import type { BlockNode, Category, DocumentItem, Org, ProductType } from '../../lib/types';

interface MaterialScope {
  materialTypeId: string;
  materialCode: string;
  supplierId: string;
}

export function DocumentFormModal({ doc, onClose, onSaved }: { doc?: DocumentItem; onClose: () => void; onSaved?: (id: string) => void }) {
  const { projectId } = useProject();
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const typesQ = useQuery({ queryKey: ['categories', 'DOCUMENT_TYPE'], queryFn: () => api.get<{ items: Category[] }>('/categories', { type: 'DOCUMENT_TYPE' }) });
  const wiQ = useQuery({ queryKey: ['categories', 'WORK_ITEM'], queryFn: () => api.get<{ items: Category[] }>('/categories', { type: 'WORK_ITEM' }) });
  const matQ = useQuery({ queryKey: ['categories', 'MATERIAL_TYPE'], queryFn: () => api.get<{ items: Category[] }>('/categories', { type: 'MATERIAL_TYPE' }) });
  const supQ = useQuery({ queryKey: ['organizations', 'SUPPLIER'], queryFn: () => api.get<{ items: Org[] }>('/organizations', { type: 'SUPPLIER' }) });
  const treeQ = useQuery({ queryKey: ['tree', projectId], queryFn: () => api.get<{ tree: BlockNode[] }>(`/projects/${projectId}/tree`) });
  const ptQ = useQuery({ queryKey: ['product-types', projectId], queryFn: () => api.get<{ items: ProductType[] }>(`/projects/${projectId}/product-types`) });
  const membersQ = useQuery({
    queryKey: ['members', projectId],
    queryFn: () => api.get<{ items: { active: boolean; user: { id: string; fullName: string } }[] }>(`/projects/${projectId}/members`),
  });

  const [f, setF] = useState({
    code: doc?.code ?? '',
    name: doc?.name ?? '',
    typeId: doc?.type.id ?? '',
    workItemId: doc?.workItem?.id ?? '',
    ownerId: doc?.owner?.id ?? user?.id ?? '',
    note: doc?.note ?? '',
    revision: '00',
    responsibleName: '',
  });
  const [blockIds, setBlockIds] = useState<string[]>(doc?.blockIds ?? []);
  const [productTypeIds, setProductTypeIds] = useState<string[]>(doc?.scopes.filter((s) => s.productTypeId).map((s) => s.productTypeId!) ?? []);
  const [materials, setMaterials] = useState<MaterialScope[]>(
    doc?.scopes.filter((s) => s.materialTypeId || s.materialCode || s.supplierId).map((s) => ({ materialTypeId: s.materialTypeId ?? '', materialCode: s.materialCode ?? '', supplierId: s.supplierId ?? '' })) ?? [],
  );
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((s) => ({ ...s, [k]: e.target.value }));
  const toggle = (list: string[], setList: (v: string[]) => void, id: string) => setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const save = useMutation({
    mutationFn: () => {
      const body = {
        code: f.code,
        name: f.name,
        typeId: f.typeId,
        workItemId: f.workItemId,
        ownerId: f.ownerId,
        note: f.note,
        blockIds,
        scopes: [...productTypeIds.map((productTypeId) => ({ productTypeId })), ...materials],
        ...(doc ? {} : { firstRevision: { revision: f.revision, responsibleName: f.responsibleName } }),
      };
      return doc ? api.put<{ id: string }>(`/projects/${projectId}/documents/${doc.id}`, body) : api.post<{ id: string }>(`/projects/${projectId}/documents`, body);
    },
    onSuccess: (r) => {
      toast.success(doc ? 'Đã cập nhật hồ sơ' : 'Đã tạo hồ sơ');
      qc.invalidateQueries({ queryKey: ['documents', projectId] });
      qc.invalidateQueries({ queryKey: ['document', projectId] });
      qc.invalidateQueries({ queryKey: ['stats', projectId] });
      onClose();
      onSaved?.(r.id);
    },
    onError: toast.error,
  });

  const tree = treeQ.data?.tree ?? [];
  return (
    <Modal
      open
      onClose={onClose}
      title={doc ? `Sửa hồ sơ ${doc.code}` : 'Thêm hồ sơ'}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Huỷ bỏ</Button>
          <Button loading={save.isPending} disabled={!f.code || !f.name || !f.typeId} onClick={() => save.mutate()}>Lưu</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Mã hồ sơ" required>
            <input className="input" value={f.code} onChange={set('code')} autoFocus />
          </Field>
          <Field label="Tên hồ sơ" required className="sm:col-span-2">
            <input className="input" value={f.name} onChange={set('name')} />
          </Field>
          <Field label="Loại hồ sơ" required>
            <select className="input" value={f.typeId} onChange={set('typeId')}>
              <option value="">— Chọn —</option>
              {typesQ.data?.items.filter((t) => t.active || t.id === f.typeId).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>
          <Field label="Hạng mục">
            <select className="input" value={f.workItemId} onChange={set('workItemId')}>
              <option value="">— Nhiều / không xác định —</option>
              {wiQ.data?.items.filter((w) => w.active || w.id === f.workItemId).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </Field>
          <Field label="Người phụ trách chuẩn bị">
            <select className="input" value={f.ownerId} onChange={set('ownerId')}>
              {membersQ.data?.items.filter((m) => m.active).map((m) => <option key={m.user.id} value={m.user.id}>{m.user.fullName}</option>)}
            </select>
          </Field>
          {!doc && (
            <>
              <Field label="Revision ban đầu" required>
                <input className="input font-mono" value={f.revision} onChange={set('revision')} />
              </Field>
              <Field label="Người chịu trách nhiệm" className="sm:col-span-2">
                <input className="input" value={f.responsibleName} onChange={set('responsibleName')} />
              </Field>
            </>
          )}
        </div>

        <div>
          <div className="label">Block áp dụng (không chọn = toàn dự án)</div>
          <div className="flex flex-wrap gap-2">
            {tree.length === 0 && <span className="text-sm text-slate-500">Dự án chưa có Block</span>}
            {tree.map((b) => (
              <label key={b.id} className="flex items-center gap-1.5 rounded border border-slate-200 px-2 py-1 text-sm">
                <input type="checkbox" checked={blockIds.includes(b.id)} onChange={() => toggle(blockIds, setBlockIds, b.id)} />
                Block {b.code}
              </label>
            ))}
          </div>
        </div>

        <div>
          <div className="label">Mã sản phẩm áp dụng</div>
          <div className="flex max-h-32 flex-wrap gap-2 overflow-y-auto">
            {ptQ.data?.items.length === 0 && <span className="text-sm text-slate-500">Chưa có mã sản phẩm</span>}
            {ptQ.data?.items.map((p) => (
              <label key={p.id} className="flex items-center gap-1.5 rounded border border-slate-200 px-2 py-1 text-sm">
                <input type="checkbox" checked={productTypeIds.includes(p.id)} onChange={() => toggle(productTypeIds, setProductTypeIds, p.id)} />
                {p.code}
              </label>
            ))}
          </div>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="label mb-0">Vật tư áp dụng (với hồ sơ vật liệu: loại, mã vật tư, nhà cung cấp được duyệt)</span>
            <Button variant="ghost" size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setMaterials((m) => [...m, { materialTypeId: '', materialCode: '', supplierId: '' }])}>
              Thêm dòng
            </Button>
          </div>
          {materials.map((m, i) => (
            <div key={i} className="mb-2 grid grid-cols-[1fr_1fr_1fr_auto] gap-2">
              <select className="input py-1.5" value={m.materialTypeId} onChange={(e) => setMaterials((s) => s.map((x, j) => (j === i ? { ...x, materialTypeId: e.target.value } : x)))} aria-label="Loại vật tư">
                <option value="">Loại vật tư</option>
                {matQ.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <input className="input py-1.5" placeholder="Mã vật tư" value={m.materialCode} onChange={(e) => setMaterials((s) => s.map((x, j) => (j === i ? { ...x, materialCode: e.target.value } : x)))} />
              <select className="input py-1.5" value={m.supplierId} onChange={(e) => setMaterials((s) => s.map((x, j) => (j === i ? { ...x, supplierId: e.target.value } : x)))} aria-label="Nhà cung cấp">
                <option value="">Nhà cung cấp</option>
                {supQ.data?.items.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
              <button className="rounded p-1.5 text-slate-400 hover:text-red-600" onClick={() => setMaterials((s) => s.filter((_, j) => j !== i))} aria-label="Xoá dòng">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
          {supQ.data?.items.length === 0 && materials.length > 0 && <p className="text-xs text-slate-500">Chưa có nhà cung cấp — Admin thêm tại Người dùng → Đơn vị.</p>}
        </div>

        <Field label="Ghi chú">
          <textarea className="input" value={f.note} onChange={set('note')} />
        </Field>
      </div>
    </Modal>
  );
}
