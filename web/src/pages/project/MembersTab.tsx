import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api } from '../../lib/api';
import { useProject } from '../../lib/project';
import { useToast } from '../../components/Toast';
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorBox, Field, Modal, Spinner } from '../../components/ui';
import { PERMISSION_LABELS, ROLE_LABELS } from '../../lib/labels';
import type { Grant } from '../../lib/types';

interface Member {
  id: string;
  role: string;
  isLead: boolean;
  active: boolean;
  permissionOverrides?: Record<string, Grant> | null;
  user: { id: string; fullName: string; email: string; phone?: string | null; status: string; organization?: { name: string } | null };
}
interface MembersResp {
  items: Member[];
  actions: string[];
  defaultMatrix: Record<string, Record<string, Grant>>;
}

const ROLES = ['PROJECT_DIRECTOR', 'SITE_COMMANDER', 'DOCUMENT_CONTROL', 'SITE_SUPERVISOR', 'ADMIN'];
const grantText = (g: Grant | undefined) => (g === true ? 'Có' : g === 'own' ? 'Do mình tạo' : g === 'lead' ? 'Trưởng bộ phận' : 'Không');

export function MembersTab() {
  const { projectId, can } = useProject();
  const editable = can('PROJECT_SETTINGS');
  const qc = useQueryClient();
  const toast = useToast();
  const membersQ = useQuery({ queryKey: ['members', projectId], queryFn: () => api.get<MembersResp>(`/projects/${projectId}/members`) });
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Member | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: ['members', projectId] });
  const removeM = useMutation({
    mutationFn: (m: Member) => api.put(`/projects/${projectId}/members/${m.id}`, { active: !m.active }),
    onSuccess: () => {
      toast.success('Đã cập nhật');
      refresh();
    },
    onError: toast.error,
    onSettled: () => setRemoving(null),
  });

  const data = membersQ.data;
  return (
    <Card
      title="Thành viên và phân quyền theo dự án"
      actions={editable && <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>Thêm thành viên</Button>}
      bodyClassName="p-0"
    >
      {membersQ.isLoading && <Spinner />}
      <ErrorBox error={membersQ.error} />
      {data?.items.length === 0 && <EmptyState title="Dự án chưa có thành viên" />}
      {!!data?.items.length && (
        <div className="overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Họ tên</th>
                <th>Email</th>
                <th>Đơn vị</th>
                <th>Vai trò</th>
                <th>Điều chỉnh quyền</th>
                <th>Trạng thái</th>
                {editable && <th />}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.items.map((m) => (
                <tr key={m.id} className={m.active ? '' : 'opacity-60'}>
                  <td className="font-medium">{m.user.fullName}</td>
                  <td className="text-slate-600">{m.user.email}</td>
                  <td className="text-slate-600">{m.user.organization?.name ?? '—'}</td>
                  <td className="whitespace-nowrap">
                    {ROLE_LABELS[m.role]}
                    {m.isLead && <Badge tone="violet" className="ml-1.5">Trưởng bộ phận</Badge>}
                  </td>
                  <td className="text-slate-600">{m.permissionOverrides && Object.keys(m.permissionOverrides).length ? `${Object.keys(m.permissionOverrides).length} quyền` : 'Mặc định'}</td>
                  <td>{m.active ? <Badge tone="green">Đang hoạt động</Badge> : <Badge tone="gray">Đã gỡ</Badge>}</td>
                  {editable && (
                    <td className="whitespace-nowrap text-right">
                      <Button variant="ghost" size="sm" onClick={() => setEditing(m)}>Sửa</Button>
                      <Button variant="ghost" size="sm" onClick={() => setRemoving(m)}>{m.active ? 'Gỡ' : 'Kích hoạt'}</Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {adding && data && <MemberModal data={data} onClose={() => setAdding(false)} onSaved={refresh} />}
      {editing && data && <MemberModal data={data} member={editing} onClose={() => setEditing(null)} onSaved={refresh} />}
      <ConfirmDialog
        open={!!removing}
        title={removing?.active ? 'Gỡ thành viên' : 'Kích hoạt lại'}
        message={removing?.active ? `Gỡ ${removing?.user.fullName} khỏi dự án? Người này sẽ không còn thấy dự án.` : `Kích hoạt lại ${removing?.user.fullName}?`}
        danger={removing?.active}
        loading={removeM.isPending}
        onConfirm={() => removing && removeM.mutate(removing)}
        onClose={() => setRemoving(null)}
      />
    </Card>
  );
}

function MemberModal({ data, member, onClose, onSaved }: { data: MembersResp; member?: Member; onClose: () => void; onSaved: () => void }) {
  const { projectId } = useProject();
  const toast = useToast();
  const [userId, setUserId] = useState(member?.user.id ?? '');
  const [search, setSearch] = useState('');
  const [role, setRole] = useState(member?.role ?? 'DOCUMENT_CONTROL');
  const [isLead, setIsLead] = useState(member?.isLead ?? false);
  const [overrides, setOverrides] = useState<Record<string, Grant>>(member?.permissionOverrides ?? {});
  const usersQ = useQuery({
    queryKey: ['assignable', projectId, search],
    queryFn: () => api.get<{ items: { id: string; fullName: string; email: string }[] }>(`/projects/${projectId}/assignable-users`, { search }),
    enabled: !member,
  });

  const save = useMutation({
    mutationFn: () =>
      member
        ? api.put(`/projects/${projectId}/members/${member.id}`, { role, isLead, permissionOverrides: Object.keys(overrides).length ? overrides : null })
        : api.post(`/projects/${projectId}/members`, { userId, role, isLead, permissionOverrides: Object.keys(overrides).length ? overrides : null }),
    onSuccess: () => {
      toast.success('Đã lưu thành viên');
      onSaved();
      onClose();
    },
    onError: toast.error,
  });

  const defaults = data.defaultMatrix[role] ?? {};
  const setOverride = (action: string, v: string) => {
    setOverrides((o) => {
      const next = { ...o };
      if (v === 'default') delete next[action];
      else next[action] = v === 'true' ? true : v === 'false' ? false : (v as Grant);
      return next;
    });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={member ? `Phân quyền: ${member.user.fullName}` : 'Thêm thành viên'}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Huỷ bỏ</Button>
          <Button loading={save.isPending} disabled={!userId} onClick={() => save.mutate()}>Lưu</Button>
        </>
      }
    >
      <div className="space-y-4">
        {!member && (
          <Field label="Người dùng" required>
            <input className="input mb-2" placeholder="Tìm theo tên hoặc email" value={search} onChange={(e) => setSearch(e.target.value)} />
            <select className="input" size={5} value={userId} onChange={(e) => setUserId(e.target.value)}>
              {usersQ.data?.items.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName} — {u.email}
                </option>
              ))}
            </select>
          </Field>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Vai trò trong dự án" required>
            <select className="input" value={role} onChange={(e) => setRole(e.target.value)}>
              {ROLES.map((r) => (
                <option key={r} value={r}>{ROLE_LABELS[r]}</option>
              ))}
            </select>
          </Field>
          <label className="flex items-center gap-2 pt-6 text-sm">
            <input type="checkbox" checked={isLead} onChange={(e) => setIsLead(e.target.checked)} />
            Trưởng bộ phận (cấu hình checklist, huỷ lỗi ghi nhầm)
          </label>
        </div>
        <div>
          <div className="label">Ma trận quyền (mặc định theo vai trò; có thể điều chỉnh từng quyền)</div>
          <div className="max-h-80 overflow-y-auto rounded-md border border-slate-200">
            <table className="table-base">
              <thead className="sticky top-0">
                <tr>
                  <th>Thao tác</th>
                  <th>Mặc định</th>
                  <th>Điều chỉnh</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.actions.map((a) => (
                  <tr key={a}>
                    <td>{PERMISSION_LABELS[a] ?? a}</td>
                    <td className="text-slate-500">{grantText(defaults[a])}</td>
                    <td>
                      <select
                        className="input py-1 text-xs"
                        value={a in overrides ? String(overrides[a]) : 'default'}
                        onChange={(e) => setOverride(a, e.target.value)}
                      >
                        <option value="default">Theo mặc định</option>
                        <option value="true">Có</option>
                        <option value="false">Không</option>
                        <option value="own">Do mình tạo</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </Modal>
  );
}
