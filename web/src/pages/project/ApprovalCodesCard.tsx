import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api } from '../../lib/api';
import { useProject } from '../../lib/project';
import { useToast } from '../../components/Toast';
import { Badge, Button, Card, Field, Modal, Spinner, StatusBadge } from '../../components/ui';
import { APPROVAL_GROUP } from '../../lib/labels';
import type { ApprovalCode } from '../../lib/types';

/** Bảng mã duyệt theo dự án: ký hiệu của tư vấn ánh xạ về nhóm A / B / C. */
export function ApprovalCodesCard() {
  const { projectId, can } = useProject();
  const editable = can('PROJECT_SETTINGS');
  const qc = useQueryClient();
  const toast = useToast();
  const [edit, setEdit] = useState<Partial<ApprovalCode> | null>(null);
  const listQ = useQuery({ queryKey: ['approval-codes', projectId], queryFn: () => api.get<{ items: ApprovalCode[] }>(`/projects/${projectId}/approval-codes`) });

  const save = useMutation({
    mutationFn: (body: Partial<ApprovalCode>) => {
      const { id, ...rest } = body;
      const payload = { code: rest.code, description: rest.description, group: rest.group, sortOrder: rest.sortOrder ? Number(rest.sortOrder) : undefined, active: rest.active };
      return id ? api.put(`/projects/${projectId}/approval-codes/${id}`, payload) : api.post(`/projects/${projectId}/approval-codes`, payload);
    },
    onSuccess: () => {
      toast.success('Đã lưu mã duyệt');
      setEdit(null);
      qc.invalidateQueries({ queryKey: ['approval-codes', projectId] });
    },
    onError: toast.error,
  });

  return (
    <Card
      title="Bảng mã duyệt của tư vấn"
      actions={editable && <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setEdit({ group: 'APPROVED', active: true })}>Thêm mã</Button>}
      bodyClassName="p-0"
    >
      <p className="border-b border-slate-200 px-4 py-2 text-xs text-slate-500">
        Ký hiệu mã có thể khác nhau giữa các tư vấn; mỗi mã ánh xạ về một trong ba nhóm. Mã đã dùng cho hồ sơ không được đổi ký hiệu hoặc nhóm.
      </p>
      {listQ.isLoading && <Spinner />}
      <table className="table-base">
        <thead>
          <tr>
            <th>Ký hiệu</th>
            <th>Mô tả</th>
            <th>Nhóm</th>
            <th>Trạng thái</th>
            {editable && <th />}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {listQ.data?.items.map((c) => (
            <tr key={c.id} className={c.active ? '' : 'opacity-60'}>
              <td className="font-mono font-semibold">{c.code}</td>
              <td>{c.description}</td>
              <td><StatusBadge map={APPROVAL_GROUP} value={c.group} /></td>
              <td>{c.active ? <Badge tone="green">Đang dùng</Badge> : <Badge tone="gray">Ngừng dùng</Badge>}</td>
              {editable && (
                <td className="whitespace-nowrap text-right">
                  <Button variant="ghost" size="sm" onClick={() => setEdit(c)}>Sửa</Button>
                  <Button variant="ghost" size="sm" onClick={() => save.mutate({ id: c.id, active: !c.active })}>{c.active ? 'Ngừng dùng' : 'Dùng lại'}</Button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit?.id ? 'Sửa mã duyệt' : 'Thêm mã duyệt'}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEdit(null)}>Huỷ bỏ</Button>
            <Button loading={save.isPending} onClick={() => edit && save.mutate(edit)}>Lưu</Button>
          </>
        }
      >
        {edit && (
          <div className="space-y-3">
            <Field label="Ký hiệu" required><input className="input font-mono" value={edit.code ?? ''} onChange={(e) => setEdit({ ...edit, code: e.target.value })} autoFocus /></Field>
            <Field label="Mô tả" required><input className="input" value={edit.description ?? ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
            <Field label="Nhóm" required>
              <select className="input" value={edit.group} onChange={(e) => setEdit({ ...edit, group: e.target.value as ApprovalCode['group'] })}>
                {Object.entries(APPROVAL_GROUP).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </Field>
          </div>
        )}
      </Modal>
    </Card>
  );
}
