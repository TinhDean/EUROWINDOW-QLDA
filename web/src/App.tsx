import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { useProject } from './lib/project';
import { Layout } from './components/Layout';
import { EmptyState, Spinner } from './components/ui';
import { LoginPage } from './pages/Login';
import { DashboardPage } from './pages/Dashboard';
import { ProjectPage } from './pages/project/ProjectPage';
import { PositionDetailPage } from './pages/project/PositionDetail';
import { CategoriesPage } from './pages/Categories';
import { UsersPage } from './pages/Users';
import { SettingsPage } from './pages/Settings';
import { DocumentsPage } from './pages/documents/DocumentsPage';
import { DocumentDetailPage } from './pages/documents/DocumentDetail';
import { MaterialInspectionsPage } from './pages/materials/MaterialInspectionsPage';
import { MaterialInspectionDetailPage } from './pages/materials/MaterialInspectionDetail';
import { MaterialMinutesPrintPage } from './pages/materials/MaterialMinutesPrint';
import { InstallationInspectionsPage } from './pages/installation/InstallationInspectionsPage';
import { InstallationInspectionDetailPage } from './pages/installation/InstallationInspectionDetail';
import { DefectsPage } from './pages/defects/DefectsPage';
import { DefectDetailPage } from './pages/defects/DefectDetail';
import { DefectsPrintPage } from './pages/defects/DefectsPrint';
import { ReportsPage } from './pages/Reports';
import { InstallationMinutesPrintPage } from './pages/installation/InstallationMinutesPrint';
import { lazy, Suspense, type ReactNode } from 'react';
import { PublicLayout } from './pages/public/PublicLayout';
import { GUIDE_PATHS } from './pages/public/paths';

// Giới thiệu và hướng dẫn tải lười: trang đăng nhập không phải tải kèm nội dung tài liệu
const IntroPage = lazy(() => import('./pages/public/IntroPage').then((m) => ({ default: m.IntroPage })));
const GuidePage = lazy(() => import('./pages/public/GuidePage').then((m) => ({ default: m.GuidePage })));

/** Trang cần có dự án đang chọn. */
function NeedProject({ children }: { children: ReactNode }) {
  const { projectId, projectsLoading, projects, project } = useProject();
  if (projectsLoading) return <Spinner />;
  if (projects.length === 0 || !projectId)
    return <EmptyState title="Bạn chưa được gán vào dự án nào" description="Liên hệ Admin để được cấp quyền theo dự án." />;
  if (!project) return <Spinner />;
  return <>{children}</>;
}

export function App() {
  const { user, loading } = useAuth();
  if (loading) return <Spinner label="Đang khởi động..." />;
  if (!user) {
    return (
      <Routes>
        {/* Bốn mục trước khi đăng nhập; trang chính (/) và mọi đường dẫn khác là Đăng nhập —
            mở link sâu (ví dụ /defects/…) thì đăng nhập xong ở lại đúng trang đó */}
        <Route element={<PublicLayout />}>
          <Route path="gioi-thieu" element={<IntroPage />} />
          <Route path={GUIDE_PATHS.user.slice(1)} element={<GuidePage doc="user" />} />
          <Route path={GUIDE_PATHS.trial.slice(1)} element={<GuidePage doc="trial" />} />
          <Route path="*" element={<LoginPage />} />
        </Route>
      </Routes>
    );
  }
  return (
    <Routes>
      <Route path="inspections/installation/:id/print" element={<NeedProject><InstallationMinutesPrintPage /></NeedProject>} />
      <Route path="defects/print" element={<NeedProject><DefectsPrintPage /></NeedProject>} />
      <Route path="inspections/materials/:id/print" element={<NeedProject><MaterialMinutesPrintPage /></NeedProject>} />
      <Route element={<Layout />}>
        <Route index element={<NeedProject><DashboardPage /></NeedProject>} />
        <Route path="documents" element={<NeedProject><DocumentsPage /></NeedProject>} />
        <Route path="documents/:id" element={<NeedProject><DocumentDetailPage /></NeedProject>} />
        <Route path="inspections" element={<Navigate to="/inspections/materials" replace />} />
        <Route path="inspections/materials" element={<NeedProject><MaterialInspectionsPage /></NeedProject>} />
        <Route path="inspections/materials/:id" element={<NeedProject><MaterialInspectionDetailPage /></NeedProject>} />
        <Route path="inspections/installation" element={<NeedProject><InstallationInspectionsPage /></NeedProject>} />
        <Route path="inspections/installation/:id" element={<NeedProject><InstallationInspectionDetailPage /></NeedProject>} />
        <Route path="defects" element={<NeedProject><DefectsPage /></NeedProject>} />
        <Route path="defects/:id" element={<NeedProject><DefectDetailPage /></NeedProject>} />
        <Route path="reports" element={<NeedProject><ReportsPage /></NeedProject>} />
        <Route path="project" element={<NeedProject><ProjectPage /></NeedProject>} />
        <Route path="project/positions/:id" element={<NeedProject><PositionDetailPage /></NeedProject>} />
        <Route path="categories" element={<CategoriesPage />} />
        <Route path="users" element={user.isAdmin ? <UsersPage /> : <Navigate to="/" replace />} />
        <Route path="settings" element={<SettingsPage />} />
        {/* Đã đăng nhập vẫn đọc được hướng dẫn (link gửi cho nhau không bị "không tìm thấy") */}
        <Route path={GUIDE_PATHS.user.slice(1)} element={<Suspense fallback={<Spinner />}><GuidePage doc="user" /></Suspense>} />
        <Route path={GUIDE_PATHS.trial.slice(1)} element={<Suspense fallback={<Spinner />}><GuidePage doc="trial" /></Suspense>} />
        <Route path="gioi-thieu" element={<Navigate to="/" replace />} />
        <Route path="*" element={<EmptyState title="Không tìm thấy trang" />} />
      </Route>
    </Routes>
  );
}
