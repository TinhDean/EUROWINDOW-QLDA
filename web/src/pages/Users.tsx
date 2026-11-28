import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
import { api, type Paged } from '../lib/api';
import { useToast } from '../components/Toast';
import { Badge, Button, Card, EmptyState, ErrorBox, Field, Modal, PageHeader, Pagination, Spinner, Tabs } from '../components/ui';
import { ORG_TYPES, ROLE_LABELS, fmtDateTime } from '../lib/labels';
import type { Org } from '../lib/types';

interface UserRow {
  id: string;
  fullName: string;
  email: string;
  phone?: string | null;
  status: string;
  isAdmin: boolean;
  lastLoginAt?: string | null;
  organization?: { id: string; name: string } | null;
  memberships: { id: string; role: string; isLead: boolean; project: { id: string; code: string } }[];
}

export function UsersPage() {
  const [tab, setTab] = useState<'users' | 'orgs'>('users');
  return (
    <div>
      <PageHeader title="Người dùng" subtitle="Quyền được cấp theo từng dự án tại Dự án → Thành viên & phân quyền." />
      <Tabs tabs={[{ key: 'users', label: 'Tài khoản' }, { key: 'orgs', label: 'Đơn vị' }]} value={tab} onChange={setTab} />
      {tab === 'users' ? <UsersTab /> : <OrgsTab />}
    </div>
  );
}

function UsersTab() {
  const qc = useQueryClient();
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [edit, setEdit] = useState<Partial<UserRow> & { password?: string; organizationId?: string } | null>(null);
  const listQ = useQuery({ queryKey: ['users', page, term], queryFn: () => api.get<Paged<UserRow>>('/users', { page, pageSize: 50, search: term }) });
  const orgsQ = useQuery({ queryKey: ['organizations'], queryFn: () => api.get<{ items: Org[] }>('/organizations') });

  const save = useMutation({
    mutationFn: () => {
      const body = {
        fullName: edit!.fullName,
        email: edit!.email,
        phone: edit!.phone ?? '',
        organizationId: edit!.organizationId ?? '',
        isAdmin: !!edit!.isAdmin,
        status: edit!.status ?? 'ACTIVE',
        ...(edit!.password ? { password: edit!.password } : {}),
      };
      return edit!.id ? api.put(`/users/${edit!.id}`, body) : api.post('/users', body);
    },
    onSuccess: () => {
      toast.success('Đã lưu người dùng');
      setEdit(null);
      qc.invalidateQueries({ queryKey: ['users'] });
    },
    onError: toast.error,
  });

  return (
    <Card bodyClassName="p-0">
      <div className="flex flex-wrap gap-2 border-b border-slate-200 p-4">
        <form className="relative min-w-[220px] flex-1" onSubmit={(e) => { e.preventDefault(); setPage(1); setTerm(search); }}>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Tìm theo tên, email (Enter)" value={search} onChange={(e) => setSearch(e.target.value)} />
        </form>
        <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEdit({ status: 'ACTIVE' })}>Thêm người dùng</Button>
      </div>
      {listQ.isLoading && <Spinner />}
      <ErrorBox error={listQ.error} />
      {listQ.data?.total === 0 && <EmptyState title="Không có người dùng" />}
      {!!listQ.data?.total && (
        <>
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Họ tên</th>
                  <th>Email</th>
                  <th>Đơn vị</th>
                  <th>Dự án & vai trò</th>
                  <th>Đăng nhập gần nhất</th>
                  <th>Trạng thái</th>
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {listQ.data.items.map((u) => (
                  <tr key={u.id}>
                    <td className="font-medium">
                      {u.fullName} {u.isAdmin && <Badge tone="violet" className="ml-1">Admin</Badge>}
                    </td>
                    <td className="text-slate-600">{u.email}</td>
                    <td className="text-slate-600">{u.organization?.name ?? '—'}</td>
                    <td className="text-xs text-slate-600">
                      {u.memberships.length ? u.memberships.map((m) => `${m.project.code}: ${ROLE_LABELS[m.role]}${m.isLead ? ' (trưởng)' : ''}`).join(' · ') : '—'}
                    </td>
                    <td className="whitespace-nowrap text-slate-600">{fmtDateTime(u.lastLoginAt)}</td>
                    <td>{u.status === 'ACTIVE' ? <Badge tone="green">Hoạt động</Badge> : <Badge tone="red">Đã khoá</Badge>}</td>
                    <td className="text-right">
                      <Button variant="ghost" size="sm" onClick={() => setEdit({ ...u, organizationId: u.organization?.id })}>Sửa</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={listQ.data.page} pageSize={listQ.data.pageSize} total={listQ.data.total} onChange={setPage} />
        </>
      )}
      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit?.id ? 'Sửa người dùng' : 'Thêm người dùng'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEdit(null)}>Huỷ bỏ</Button>
            <Button loading={save.isPending} onClick={() => save.mutate()}>Lưu</Button>
          </>
        }
      >
        {edit && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Họ tên" required>
              <input className="input" value={edit.fullName ?? ''} onChange={(e) => setEdit({ ...edit, fullName: e.target.value })} />
            </Field>
            <Field label="Email" required>
              <input className="input" type="email" value={edit.email ?? ''} onChange={(e) => setEdit({ ...edit, email: e.target.value })} />
            </Field>
            <Field label="Điện thoại">
              <input className="input" value={edit.phone ?? ''} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} />
            </Field>
            <Field label="Đơn vị">
              <select className="input" value={edit.organizationId ?? ''} onChange={(e) => setEdit({ ...edit, organizationId: e.target.value })}>
                <option value="">— Chọn —</option>
                {orgsQ.data?.items.map((o) => (
                  <option key={o.id} value={o.id}>{o.name} ({ORG_TYPES[o.type]})</option>
                ))}
              </select>
            </Field>
            <Field label={edit.id ? 'Đặt lại mật khẩu' : 'Mật khẩu ban đầu'} required={!edit.id} hint="Tối thiểu 8 ký tự">
              <input className="input" type="password" autoComplete="new-password" value={edit.password ?? ''} onChange={(e) => setEdit({ ...edit, password: e.target.value })} />
            </Field>
            <Field label="Trạng thái">
              <select className="input" value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}>
                <option value="ACTIVE">Hoạt động</option>
                <option value="LOCKED">Khoá</option>
              </select>
            </Field>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" checked={!!edit.isAdmin} onChange={(e) => setEdit({ ...edit, isAdmin: e.target.checked })} />
              Admin hệ thống (toàn quyền, thấy mọi dự án)
            </label>
          </div>
        )}
      </Modal>
    </Card>
  );
}

function OrgsTab() {
  const qc = useQueryClient();
  const toast = useToast();
  const [edit, setEdit] = useState<Partial<Org> | null>(null);
  const listQ = useQuery({ queryKey: ['organizations'], queryFn: () => api.get<{ items: Org[] }>('/organizations') });
  const save = useMutation({
    mutationFn: () => {
      const body = { name: edit!.name, type: edit!.type ?? 'SUPPLIER', note: edit!.note ?? '' };
      return edit!.id ? api.put(`/organizations/${edit!.id}`, body) : api.post('/organizations', body);
    },
    onSuccess: () => {
      toast.success('Đã lưu đơn vị');
      setEdit(null);
      qc.invalidateQueries({ queryKey: ['organizations'] });
    },
    onError: toast.error,
  });
  return (
    <Card title="Đơn vị tham gia" actions={<Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setEdit({ type: 'SUPPLIER' })}>Thêm đơn vị</Button>} bodyClassName="p-0">
      {listQ.isLoading && <Spinner />}
      {listQ.data?.items.length === 0 && <EmptyState title="Chưa có đơn vị" />}
      {!!listQ.data?.items.length && (
        <div className="overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Tên đơn vị</th>
                <th>Loại</th>
                <th>Ghi chú</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {listQ.data.items.map((o) => (
                <tr key={o.id}>
                  <td className="font-medium">{o.name}</td>
                  <td>{ORG_TYPES[o.type]}</td>
                  <td className="text-slate-600">{o.note ?? '—'}</td>
                  <td className="text-right">
                    <Button variant="ghost" size="sm" onClick={() => setEdit(o)}>Sửa</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit?.id ? 'Sửa đơn vị' : 'Thêm đơn vị'}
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
            <Field label="Tên đơn vị" required>
              <input className="input" value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </Field>
            <Field label="Loại" required>
              <select className="input" value={edit.type} onChange={(e) => setEdit({ ...edit, type: e.target.value })}>
                {Object.entries(ORG_TYPES).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </Field>
            <Field label="Ghi chú">
              <input className="input" value={edit.note ?? ''} onChange={(e) => setEdit({ ...edit, note: e.target.value })} />
            </Field>
          </div>
        )}
      </Modal>
    </Card>
  );
}
