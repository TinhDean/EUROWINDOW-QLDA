import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { ChecklistTemplatesPanel } from './installation/ChecklistTemplates';
import { useAuth } from '../lib/auth';
import { useToast } from '../components/Toast';
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorBox, Field, Modal, PageHeader, Spinner } from '../components/ui';
import { CATEGORY_TYPES } from '../lib/labels';
import type { Category } from '../lib/types';

export function CategoriesPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [params] = useSearchParams();
  const [type, setType] = useState(params.get('tab') === 'checklists' ? 'CHECKLIST' : 'WORK_ITEM');
  const [edit, setEdit] = useState<Partial<Category> | null>(null);
  const [del, setDel] = useState<Category | null>(null);
  // Quyền cấu hình: Admin hoặc trưởng bộ phận hồ sơ — backend kiểm tra lại
  const meQ = useQuery({ queryKey: ['me'], queryFn: () => api.get<{ memberships: { role: string; isLead: boolean }[] }>('/auth/me') });
  const editable = !!user?.isAdmin || !!meQ.data?.memberships.some((m) => m.role === 'ADMIN' || (m.role === 'DOCUMENT_CONTROL' && m.isLead));

  const listQ = useQuery({ queryKey: ['categories', type], queryFn: () => api.get<{ items: Category[] }>('/categories', { type }) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['categories'] });

  const save = useMutation({
    mutationFn: () => {
      const body = { type, code: edit!.code, name: edit!.name, groupName: edit!.groupName ?? '', sortOrder: edit!.sortOrder ? Number(edit!.sortOrder) : undefined };
      return edit!.id ? api.put(`/categories/${edit!.id}`, body) : api.post('/categories', body);
    },
    onSuccess: () => {
      toast.success('Đã lưu danh mục');
      setEdit(null);
      refresh();
    },
    onError: toast.error,
  });
  const toggle = useMutation({
    mutationFn: (c: Category) => api.put(`/categories/${c.id}`, { active: !c.active }),
    onSuccess: () => {
      toast.success('Đã cập nhật');
      refresh();
    },
    onError: toast.error,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/categories/${id}`),
    onSuccess: () => {
      toast.success('Đã xoá');
      refresh();
    },
    onError: toast.error,
    onSettled: () => setDel(null),
  });

  const items = listQ.data?.items ?? [];
  return (
    <div>
      <PageHeader title="Danh mục" subtitle="Mục đã được dữ liệu sử dụng chỉ được ngừng sử dụng, không được xoá." />
      <div className="grid gap-5 lg:grid-cols-[240px_1fr]">
        <nav className="card h-fit p-2">
          {Object.entries(CATEGORY_TYPES).map(([k, v]) => (
            <button
              key={k}
              onClick={() => setType(k)}
              className={`block w-full rounded-md px-3 py-2 text-left text-sm ${type === k ? 'bg-brand-50 font-medium text-brand-700' : 'text-slate-600 hover:bg-slate-50'}`}
            >
              {v}
            </button>
          ))}
          <div className="my-2 border-t border-slate-200" />
          <button
            onClick={() => setType('CHECKLIST')}
            className={`block w-full rounded-md px-3 py-2 text-left text-sm ${type === 'CHECKLIST' ? 'bg-brand-50 font-medium text-brand-700' : 'text-slate-600 hover:bg-slate-50'}`}
          >
            Checklist mẫu (theo dự án)
          </button>
        </nav>
        {type === 'CHECKLIST' ? <ChecklistTemplatesPanel /> : (
        <Card
          title={CATEGORY_TYPES[type]}
          actions={editable && <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setEdit({})}>Thêm</Button>}
          bodyClassName="p-0"
        >
          {listQ.isLoading && <Spinner />}
          <ErrorBox error={listQ.error} />
          {listQ.data && items.length === 0 && <EmptyState title="Chưa có mục nào" />}
          {items.length > 0 && (
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>Mã</th>
                    <th>Tên</th>
                    {type === 'DEFECT_TYPE' && <th>Nhóm</th>}
                    <th>Thứ tự</th>
                    <th>Trạng thái</th>
                    {editable && <th />}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((c) => (
                    <tr key={c.id} className={c.active ? '' : 'opacity-60'}>
                      <td className="font-mono text-xs">{c.code}</td>
                      <td className="font-medium">{c.name}</td>
                      {type === 'DEFECT_TYPE' && <td className="text-slate-600">{c.groupName ?? '—'}</td>}
                      <td className="tabular-nums">{c.sortOrder}</td>
                      <td>{c.active ? <Badge tone="green">Đang dùng</Badge> : <Badge tone="gray">Ngừng sử dụng</Badge>}</td>
                      {editable && (
                        <td className="whitespace-nowrap text-right">
                          <Button variant="ghost" size="sm" onClick={() => setEdit(c)}>Sửa</Button>
                          <Button variant="ghost" size="sm" onClick={() => toggle.mutate(c)}>{c.active ? 'Ngừng dùng' : 'Dùng lại'}</Button>
                          <Button variant="ghost" size="sm" onClick={() => setDel(c)}>Xoá</Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        )}
      </div>
      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit?.id ? 'Sửa danh mục' : `Thêm ${CATEGORY_TYPES[type]}`}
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
            <Field label="Mã" required>
              <input className="input" value={edit.code ?? ''} onChange={(e) => setEdit({ ...edit, code: e.target.value })} autoFocus />
            </Field>
            <Field label="Tên" required>
              <input className="input" value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </Field>
            {type === 'DEFECT_TYPE' && (
              <Field label="Nhóm">
                <input className="input" value={edit.groupName ?? ''} onChange={(e) => setEdit({ ...edit, groupName: e.target.value })} />
              </Field>
            )}
            <Field label="Thứ tự">
              <input type="number" className="input" value={edit.sortOrder ?? ''} onChange={(e) => setEdit({ ...edit, sortOrder: e.target.value as unknown as number })} />
            </Field>
          </div>
        )}
      </Modal>
      <ConfirmDialog
        open={!!del}
        title="Xoá mục danh mục"
        message={`Xoá "${del?.name}"? Nếu mục đã được sử dụng, hệ thống sẽ từ chối — hãy chọn Ngừng dùng.`}
        danger
        confirmLabel="Xoá"
        loading={remove.isPending}
        onConfirm={() => del && remove.mutate(del.id)}
        onClose={() => setDel(null)}
      />
    </div>
  );
}
