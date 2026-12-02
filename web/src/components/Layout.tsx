import { useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import clsx from 'clsx';
import {
  AlertOctagon,
  BarChart3,
  BookOpen,
  Building2,
  ChevronRight,
  ClipboardCheck,
  FileText,
  FolderTree,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  PackageCheck,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useProject } from '../lib/project';
import { ROLE_LABELS } from '../lib/labels';
import { NotificationBell } from './NotificationBell';

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  children?: NavItem[];
  adminOnly?: boolean;
}

const NAV: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4" /> },
  { to: '/documents', label: 'Hồ sơ', icon: <FileText className="h-4 w-4" /> },
  {
    to: '/inspections',
    label: 'Hồ sơ nghiệm thu',
    icon: <ClipboardCheck className="h-4 w-4" />,
    children: [
      { to: '/inspections/materials', label: 'Nghiệm thu vật liệu đầu vào', icon: <PackageCheck className="h-4 w-4" /> },
      { to: '/inspections/installation', label: 'Nghiệm thu lắp đặt', icon: <ClipboardCheck className="h-4 w-4" /> },
    ],
  },
  { to: '/defects', label: 'Quản lý lỗi', icon: <AlertOctagon className="h-4 w-4" /> },
  { to: '/reports', label: 'Báo cáo', icon: <BarChart3 className="h-4 w-4" /> },
  { to: '/project', label: 'Dự án', icon: <FolderTree className="h-4 w-4" /> },
  { to: '/categories', label: 'Danh mục', icon: <ListChecks className="h-4 w-4" /> },
  { to: '/users', label: 'Người dùng', icon: <Users className="h-4 w-4" />, adminOnly: true },
  { to: '/settings', label: 'Cài đặt', icon: <Settings className="h-4 w-4" /> },
  { to: '/huong-dan-su-dung', label: 'Hướng dẫn sử dụng', icon: <BookOpen className="h-4 w-4" /> },
];

const CRUMBS: Record<string, string> = {
  documents: 'Hồ sơ',
  inspections: 'Hồ sơ nghiệm thu',
  materials: 'Nghiệm thu vật liệu đầu vào',
  installation: 'Nghiệm thu lắp đặt',
  defects: 'Quản lý lỗi',
  reports: 'Báo cáo',
  project: 'Dự án',
  positions: 'Vị trí sản phẩm',
  categories: 'Danh mục',
  users: 'Người dùng',
  settings: 'Cài đặt',
  'huong-dan-su-dung': 'Hướng dẫn sử dụng',
  'huong-dan-chay-thu': 'Hướng dẫn chạy thử',
};

function NavLinkItem({ item, onNavigate }: { item: NavItem; onNavigate: () => void }) {
  return (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      onClick={onNavigate}
      className={({ isActive }) =>
        clsx(
          'flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors',
          isActive ? 'bg-white/10 font-medium text-white' : 'text-slate-300 hover:bg-white/5 hover:text-white',
        )
      }
    >
      {item.icon}
      <span className="truncate">{item.label}</span>
    </NavLink>
  );
}

function Sidebar({ onNavigate }: { onNavigate: () => void }) {
  const { user } = useAuth();
  return (
    <nav className="flex h-full flex-col bg-brand-900">
      <Link to="/" onClick={onNavigate} className="flex items-center gap-2.5 border-b border-white/10 px-4 py-4">
        <div className="flex h-8 w-8 items-center justify-center rounded bg-white/10">
          <Building2 className="h-5 w-5 text-white" />
        </div>
        <div className="leading-tight">
          <div className="text-sm font-bold tracking-wide text-white">EUROWINDOW</div>
          <div className="text-[11px] text-slate-400">QA/QC Document Management</div>
        </div>
      </Link>
      <div className="flex-1 space-y-0.5 overflow-y-auto px-2 py-3">
        {NAV.filter((n) => !n.adminOnly || user?.isAdmin).map((item) =>
          item.children ? (
            <div key={item.to} className="pt-2">
              <div className="flex items-center gap-2.5 px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {item.label}
              </div>
              <div className="space-y-0.5 pl-2">
                {item.children.map((c) => (
                  <NavLinkItem key={c.to} item={c} onNavigate={onNavigate} />
                ))}
              </div>
              <div className="pb-2" />
            </div>
          ) : (
            <NavLinkItem key={item.to} item={item} onNavigate={onNavigate} />
          ),
        )}
      </div>
    </nav>
  );
}

function Breadcrumb() {
  const { pathname } = useLocation();
  const parts = pathname.split('/').filter(Boolean);
  return (
    <ol className="flex min-w-0 items-center gap-1 text-xs text-slate-500">
      <li>
        <Link to="/" className="hover:text-slate-700">
          Trang chủ
        </Link>
      </li>
      {parts.map((p, i) => {
        const label = CRUMBS[p];
        if (!label) return null;
        const to = '/' + parts.slice(0, i + 1).join('/');
        return (
          <li key={to} className="flex min-w-0 items-center gap-1">
            <ChevronRight className="h-3 w-3 shrink-0" />
            <Link to={to} className="truncate hover:text-slate-700">
              {label}
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

export function Layout() {
  const [open, setOpen] = useState(false);
  const { user, logout } = useAuth();
  const { projects, projectId, setProjectId, myRole, isLead } = useProject();

  return (
    <div className="flex min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block">
        <Sidebar onNavigate={() => undefined} />
      </aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw]">
            <Sidebar onNavigate={() => setOpen(false)} />
            <button className="absolute right-2 top-3 rounded p-1 text-slate-300 hover:text-white" onClick={() => setOpen(false)} aria-label="Đóng menu">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
          <div className="flex items-center gap-3 px-4 py-2.5">
            <button className="rounded p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setOpen(true)} aria-label="Mở menu">
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <label htmlFor="project-select" className="hidden text-xs font-medium text-slate-500 sm:block">
                Dự án
              </label>
              <select
                id="project-select"
                className="input max-w-xs py-1.5 font-medium"
                value={projectId ?? ''}
                onChange={(e) => setProjectId(e.target.value)}
                disabled={projects.length === 0}
              >
                {projects.length === 0 && <option value="">Chưa được gán dự án</option>}
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="hidden text-right leading-tight sm:block">
              <div className="text-sm font-medium text-slate-800">{user?.fullName}</div>
              <div className="text-xs text-slate-500">
                {myRole ? ROLE_LABELS[myRole] : user?.isAdmin ? ROLE_LABELS.SYSTEM_ADMIN : ''}
                {isLead && ' · Trưởng bộ phận'}
              </div>
            </div>
            <NotificationBell />
            <button className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700" onClick={logout} title="Đăng xuất" aria-label="Đăng xuất">
              <LogOut className="h-5 w-5" />
            </button>
          </div>
          <div className="border-t border-slate-100 px-4 py-1.5">
            <Breadcrumb />
          </div>
        </header>
        <main className="min-w-0 flex-1 px-4 py-5 sm:px-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
