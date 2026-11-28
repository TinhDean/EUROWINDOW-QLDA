import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api, type Paged } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useProject } from '../lib/project';
import { useToast } from '../components/Toast';
import { Button, Card, EmptyState, ErrorBox, Field, PageHeader, Pagination, Spinner, StatusBadge, Tabs } from '../components/ui';
import { ACTION_LABELS, PROJECT_STATUS, ROLE_LABELS, fmtDate, fmtDateTime } from '../lib/labels';
import type { ActivityLog } from '../lib/types';
import { ProjectForm } from './project/InfoTab';

type TabKey = 'projects' | 'activity' | 'password';

export function SettingsPage() {
  const { user } = useAuth();
  const { projectId, can } = useProject();
  const [tab, setTab] = useState<TabKey>(user?.isAdmin ? 'projects' : 'password');
  const tabs: { key: TabKey; label: string }[] = [
    ...(user?.isAdmin ? [{ key: 'projects' as const, label: 'Quản lý dự án' }] : []),
    ...(projectId && can('REPORT_VIEW') ? [{ key: 'activity' as const, label: 'Nhật ký thao tác' }] : []),
    { key: 'password', label: 'Đổi mật khẩu' },
  ];
  return (
    <div>
      <PageHeader title="Cài đặt" />
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'projects' && <ProjectsAdmin />}
      {tab === 'activity' && <ActivityTab />}
      {tab === 'password' && <PasswordTab />}
    </div>
  );
}

function ProjectsAdmin() {
  const { projects, setProjectId, projectsLoading } = useProject();
  const [creating, setCreating] = useState(false);
  if (creating) return <ProjectForm onDone={(p) => { setCreating(false); if (p) setProjectId(p.id); }} />;
  return (
    <Card title="Danh sách dự án" actions={<Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>Tạo dự án</Button>} bodyClassName="p-0">
      {projectsLoading && <Spinner />}
      {!projectsLoading && projects.length === 0 && <EmptyState title="Chưa có dự án" />}
      {projects.length > 0 && (
        <div className="overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Mã</th>
                <th>Tên dự án</th>
                <th>Chủ đầu tư</th>
                <th>Thời gian</th>
                <th className="text-right">Block</th>
                <th className="text-right">Vị trí</th>
                <th>Trạng thái</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {projects.map((p) => (
                <tr key={p.id}>
                  <td className="font-semibold">{p.code}</td>
                  <td>{p.name}</td>
                  <td className="text-slate-600">{p.investor?.name ?? '—'}</td>
                  <td className="whitespace-nowrap text-slate-600">{fmtDate(p.startDate)} – {fmtDate(p.endDate)}</td>
                  <td className="text-right tabular-nums">{p._count?.blocks ?? 0}</td>
                  <td className="text-right tabular-nums">{(p._count?.positions ?? 0).toLocaleString('vi-VN')}</td>
                  <td><StatusBadge map={PROJECT_STATUS} value={p.status} /></td>
                  <td className="text-right">
                    <Button variant="ghost" size="sm" onClick={() => setProjectId(p.id)}>Chọn</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function ActivityTab() {
  const { projectId, project } = useProject();
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const q = useQuery({
    queryKey: ['activity', projectId, page, action],
    queryFn: () => api.get<Paged<ActivityLog>>(`/projects/${projectId}/activity`, { page, pageSize: 50, action }),
    placeholderData: (p) => p,
  });
  return (
    <Card
      title={`Nhật ký thao tác — ${project?.code}`}
      actions={
        <select className="input w-48 py-1.5" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}>
          <option value="">Mọi thao tác</option>
          {Object.entries(ACTION_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
      }
      bodyClassName="p-0"
    >
      <p className="border-b border-slate-200 px-4 py-2 text-xs text-slate-500">Nhật ký chỉ ghi thêm, không sửa hoặc xoá được từ giao diện.</p>
      {q.isLoading && <Spinner />}
      <ErrorBox error={q.error} />
      {q.data?.total === 0 && <EmptyState title="Chưa có nhật ký" />}
      {!!q.data?.total && (
        <>
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Thời điểm</th>
                  <th>Người</th>
                  <th>Vai trò</th>
                  <th>Thao tác</th>
                  <th>Đối tượng</th>
                  <th>Nội dung</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {q.data.items.map((l) => (
                  <tr key={l.id}>
                    <td className="whitespace-nowrap text-slate-600">{fmtDateTime(l.createdAt)}</td>
                    <td className="whitespace-nowrap">{l.userName ?? '—'}</td>
                    <td className="whitespace-nowrap text-slate-600">{ROLE_LABELS[l.role ?? ''] ?? l.role ?? '—'}</td>
                    <td className="whitespace-nowrap">{ACTION_LABELS[l.action] ?? l.action}</td>
                    <td className="text-slate-600">{l.entityType}</td>
                    <td className="text-slate-700">
                      {l.summary}
                      {(l.before != null || l.after != null) && (
                        <details className="mt-1 text-xs text-slate-500">
                          <summary className="cursor-pointer">Giá trị trước / sau</summary>
                          <div className="mt-1 grid gap-2 md:grid-cols-2">
                            <pre className="max-h-40 overflow-auto rounded bg-slate-50 p-2">{JSON.stringify(l.before, null, 1)}</pre>
                            <pre className="max-h-40 overflow-auto rounded bg-slate-50 p-2">{JSON.stringify(l.after, null, 1)}</pre>
                          </div>
                        </details>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={q.data.page} pageSize={q.data.pageSize} total={q.data.total} onChange={setPage} />
        </>
      )}
    </Card>
  );
}

function PasswordTab() {
  const toast = useToast();
  const [f, setF] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const m = useMutation({
    mutationFn: () => api.post('/auth/change-password', { currentPassword: f.currentPassword, newPassword: f.newPassword }),
    onSuccess: () => {
      toast.success('Đã đổi mật khẩu');
      setF({ currentPassword: '', newPassword: '', confirm: '' });
    },
    onError: toast.error,
  });
  const mismatch = f.confirm !== '' && f.confirm !== f.newPassword;
  return (
    <Card title="Đổi mật khẩu" className="max-w-md">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!mismatch) m.mutate(); }}>
        <Field label="Mật khẩu hiện tại" required>
          <input className="input" type="password" autoComplete="current-password" value={f.currentPassword} onChange={(e) => setF({ ...f, currentPassword: e.target.value })} required />
        </Field>
        <Field label="Mật khẩu mới" required hint="Tối thiểu 8 ký tự">
          <input className="input" type="password" autoComplete="new-password" value={f.newPassword} onChange={(e) => setF({ ...f, newPassword: e.target.value })} required minLength={8} />
        </Field>
        <Field label="Nhập lại mật khẩu mới" required error={mismatch ? 'Mật khẩu nhập lại không khớp' : undefined}>
          <input className="input" type="password" autoComplete="new-password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} required />
        </Field>
        <Button type="submit" loading={m.isPending}>Đổi mật khẩu</Button>
      </form>
    </Card>
  );
}
