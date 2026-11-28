import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { useProject } from './lib/project';
import { Layout } from './components/Layout';
import { EmptyState, Spinner } from './components/ui';
import { LoginPage } from './pages/Login';
import { DashboardPage } from './pages/Dashboard';
import { PlaceholderPage } from './pages/Placeholder';
import { ProjectPage } from './pages/project/ProjectPage';
import { PositionDetailPage } from './pages/project/PositionDetail';
import { CategoriesPage } from './pages/Categories';
import { UsersPage } from './pages/Users';
import { SettingsPage } from './pages/Settings';
import { DocumentsPage } from './pages/documents/DocumentsPage';
import { DocumentDetailPage } from './pages/documents/DocumentDetail';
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
      <Route element={<Layout />}>
        <Route index element={<NeedProject><DashboardPage /></NeedProject>} />
        <Route path="documents" element={<NeedProject><DocumentsPage /></NeedProject>} />
        <Route path="documents/:id" element={<NeedProject><DocumentDetailPage /></NeedProject>} />
        <Route path="inspections" element={<Navigate to="/inspections/materials" replace />} />
        <Route path="inspections/materials" element={<PlaceholderPage title="Nghiệm thu vật liệu đầu vào" phase={3} description="Phiếu nhiều dòng vật tư, ba trạng thái tách biệt, số lượng đạt/không đạt, mã lô, hướng xử lý có người xác nhận." />} />
        <Route path="inspections/installation" element={<PlaceholderPage title="Nghiệm thu lắp đặt" phase={4} description="Checklist mẫu có nguồn, phiếu theo công đoạn, giá trị đo, lần kiểm tra, ba nhóm trạng thái vị trí." />} />
        <Route path="defects" element={<PlaceholderPage title="Quản lý lỗi" phase={5} description="Lỗi theo vị trí và lần kiểm tra, mức độ, hạn khắc phục, kiểm tra lại, chặn trình tư vấn." />} />
        <Route path="reports" element={<PlaceholderPage title="Báo cáo" phase={6} description="Biểu đồ, ma trận Block × tầng, xuất Excel/PDF, in biên bản và danh sách lỗi." />} />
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
