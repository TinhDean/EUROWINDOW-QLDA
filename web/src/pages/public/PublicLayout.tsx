import { Suspense } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import clsx from 'clsx';
import { BookOpen, Building2, Info, LogIn, PlayCircle } from 'lucide-react';
import { Spinner } from '../../components/ui';
import { GUIDE_PATHS } from './paths';

/** Bốn mục trước khi đăng nhập. Trang chính (/) là Đăng nhập. */
export const PUBLIC_NAV = [
  { to: '/gioi-thieu', label: 'Giới thiệu', short: 'Giới thiệu', icon: Info },
  { to: GUIDE_PATHS.user, label: 'Hướng dẫn sử dụng', short: 'Sử dụng', icon: BookOpen },
  { to: GUIDE_PATHS.trial, label: 'Hướng dẫn chạy thử', short: 'Chạy thử', icon: PlayCircle },
  { to: '/', label: 'Đăng nhập', short: 'Đăng nhập', icon: LogIn },
];

export function PublicLayout() {
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-30 bg-brand-900 text-white shadow">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-3 sm:gap-4 sm:px-6">
          <Link to="/" className="flex shrink-0 items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-white/10">
              <Building2 className="h-4 w-4" />
            </span>
            <span className="hidden leading-tight sm:block">
              <span className="block text-sm font-bold tracking-wide">EUROWINDOW</span>
              <span className="block text-[11px] text-brand-200">QA/QC</span>
            </span>
          </Link>
          <nav className="min-w-0 flex-1 overflow-x-auto">
            <div className="ml-auto flex w-max items-center gap-1">
            {PUBLIC_NAV.map(({ to, label, short, icon: Icon }) => {
              const login = to === '/';
              return (
                <NavLink
                  key={to}
                  to={to}
                  end
                  className={({ isActive }) =>
                    clsx(
                      'flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1.5 text-[13px] transition-colors sm:px-3 sm:text-sm',
                      login
                        ? isActive
                          ? 'bg-white font-semibold text-brand-800'
                          : 'bg-white/90 font-semibold text-brand-800 hover:bg-white'
                        : isActive
                          ? 'bg-white/15 font-medium text-white'
                          : 'text-brand-100 hover:bg-white/10 hover:text-white',
                    )
                  }
                >
                  <Icon className="hidden h-4 w-4 sm:block" />
                  <span className="sm:hidden">{short}</span>
                  <span className="hidden sm:inline">{label}</span>
                </NavLink>
              );
            })}
            </div>
          </nav>
        </div>
      </header>
      <Suspense fallback={<Spinner />}>
        <Outlet />
      </Suspense>
    </div>
  );
}
