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
import type { ReactNode } from 'react';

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
        <Route path="*" element={<LoginPage />} />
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
        <Route path="*" element={<EmptyState title="Không tìm thấy trang" />} />
      </Route>
    </Routes>
  );
}
