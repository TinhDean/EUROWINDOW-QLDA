import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useProject } from '../../lib/project';
import { useToast } from '../../components/Toast';
import { Button, Card, ConfirmDialog, EmptyState, ErrorBox, Field, Modal, Spinner } from '../../components/ui';
import type { Category, ProductType } from '../../lib/types';

export function ProductTypesTab() {
  const { projectId, can } = useProject();
  const editable = can('PROJECT_STRUCTURE');
  const qc = useQueryClient();
  const toast = useToast();
  const listQ = useQuery({ queryKey: ['product-types', projectId], queryFn: () => api.get<{ items: ProductType[] }>(`/projects/${projectId}/product-types`) });
  const workItemsQ = useQuery({ queryKey: ['categories', 'WORK_ITEM'], queryFn: () => api.get<{ items: Category[] }>('/categories', { type: 'WORK_ITEM' }) });
  const [edit, setEdit] = useState<{ id?: string; code: string; workItemId: string; description: string } | null>(null);
  const [del, setDel] = useState<ProductType | null>(null);

  const save = useMutation({
    mutationFn: () => {
      const url = `/projects/${projectId}/product-types${edit!.id ? `/${edit!.id}` : ''}`;
      const body = { code: edit!.code, workItemId: edit!.workItemId, description: edit!.description };
      return edit!.id ? api.put(url, body) : api.post(url, body);
    },
    onSuccess: () => {
      toast.success('Đã lưu mã sản phẩm');
      setEdit(null);
      qc.invalidateQueries({ queryKey: ['product-types', projectId] });
    },
    onError: toast.error,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/projects/${projectId}/product-types/${id}`),
    onSuccess: () => {
      toast.success('Đã xoá');
      qc.invalidateQueries({ queryKey: ['product-types', projectId] });
    },
    onError: toast.error,
    onSettled: () => setDel(null),
  });

  const items = listQ.data?.items ?? [];
  return (
    <Card
      title="Mã sản phẩm theo bản vẽ"
      actions={editable && <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setEdit({ code: '', workItemId: '', description: '' })}>Thêm mã sản phẩm</Button>}
      bodyClassName="p-0"
    >
      {listQ.isLoading && <Spinner />}
      <ErrorBox error={listQ.error} />
      {listQ.data && items.length === 0 && <EmptyState title="Chưa có mã sản phẩm" description="Mã sản phẩm (D1, W3, LC2...) được tạo thủ công hoặc tự động khi thêm vị trí hàng loạt." />}
      {items.length > 0 && (
        <div className="overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Mã sản phẩm</th>
                <th>Hạng mục</th>
                <th>Mô tả</th>
                <th className="text-right">Số vị trí</th>
                {editable && <th />}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((p) => (
                <tr key={p.id}>
                  <td className="font-semibold">{p.code}</td>
                  <td>{p.workItem.name}</td>
                  <td className="text-slate-600">{p.description || '—'}</td>
                  <td className="text-right tabular-nums">
                    <Link className="text-brand-700 hover:underline" to={`/project?tab=positions&productTypeId=${p.id}`}>
                      {p._count?.positions ?? 0}
                    </Link>
                  </td>
                  {editable && (
                    <td className="text-right">
                      <button className="rounded p-1 text-slate-400 hover:text-brand-600" title="Sửa" onClick={() => setEdit({ id: p.id, code: p.code, workItemId: p.workItem.id, description: p.description ?? '' })}>
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button className="rounded p-1 text-slate-400 hover:text-red-600" title="Xoá" onClick={() => setDel(p)}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit?.id ? 'Sửa mã sản phẩm' : 'Thêm mã sản phẩm'}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEdit(null)}>Huỷ bỏ</Button>
            <Button loading={save.isPending} onClick={() => save.mutate()}>Lưu</Button>
          </>
        }
      >
        {edit && (
          <div className="space-y-3">
            <Field label="Mã sản phẩm" required hint="Theo bản vẽ, ví dụ D1, W3, LC2">
              <input className="input" value={edit.code} onChange={(e) => setEdit({ ...edit, code: e.target.value })} autoFocus />
            </Field>
            <Field label="Hạng mục" required>
              <select className="input" value={edit.workItemId} onChange={(e) => setEdit({ ...edit, workItemId: e.target.value })}>
                <option value="">— Chọn hạng mục —</option>
                {workItemsQ.data?.items
                  .filter((w) => w.active || w.id === edit.workItemId)
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Mô tả">
              <input className="input" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
            </Field>
          </div>
        )}
      </Modal>
      <ConfirmDialog
        open={!!del}
        title="Xoá mã sản phẩm"
        message={`Xoá mã ${del?.code}? Chỉ xoá được khi chưa có vị trí nào dùng mã này.`}
        danger
        confirmLabel="Xoá"
        loading={remove.isPending}
        onConfirm={() => del && remove.mutate(del.id)}
        onClose={() => setDel(null)}
      />
    </Card>
  );
}
