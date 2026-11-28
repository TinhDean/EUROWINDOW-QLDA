import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import type { Permissions, Project } from './types';
import { useAuth } from './auth';

const KEY = 'ew_project';

interface ProjectState {
  projects: Project[];
  projectsLoading: boolean;
  projectId: string | null;
  setProjectId: (id: string) => void;
  project: Project | null;
  myRole: string | null;
  isLead: boolean;
  permissions: Permissions;
  /** Quyền thực hiện hành động (với 'own' cần ownerId = người dùng hiện tại). */
  can: (action: string, ownerId?: string | null) => boolean;
}

const ProjectContext = createContext<ProjectState | null>(null);

function readStored() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function ProjectProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [projectId, setProjectIdState] = useState<string | null>(readStored);

  const projectsQ = useQuery({
    queryKey: ['projects'],
    queryFn: () => api.get<{ items: Project[] }>('/projects'),
    enabled: !!user,
  });
  const projects = useMemo(() => projectsQ.data?.items ?? [], [projectsQ.data]);

  // Chọn dự án mặc định / bỏ dự án không còn quyền
  useEffect(() => {
    if (!projectsQ.data) return;
    if (!projectId || !projects.some((p) => p.id === projectId)) {
      setProjectIdState(projects[0]?.id ?? null);
    }
  }, [projectsQ.data, projects, projectId]);

  const setProjectId = (id: string) => {
    setProjectIdState(id);
    try {
      localStorage.setItem(KEY, id);
    } catch {
      /* ignore */
    }
  };

  const detailQ = useQuery({
    queryKey: ['project', projectId],
    queryFn: () => api.get<{ project: Project; myRole: string | null; isLead: boolean; permissions: Permissions }>(`/projects/${projectId}`),
    enabled: !!projectId && !!user,
  });

  const value = useMemo<ProjectState>(() => {
    const permissions = detailQ.data?.permissions ?? {};
    return {
      projects,
      projectsLoading: projectsQ.isLoading,
      projectId,
      setProjectId,
      project: detailQ.data?.project ?? null,
      myRole: detailQ.data?.myRole ?? null,
      isLead: detailQ.data?.isLead ?? false,
      permissions,
      can: (action, ownerId) => {
        const g = permissions[action];
        if (g === 'own') return !!ownerId && ownerId === user?.id;
        return g === true;
      },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects, projectsQ.isLoading, projectId, detailQ.data, user?.id]);

  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

export function useProject() {
  const ctx = useContext(ProjectContext);
  if (!ctx) throw new Error('useProject outside ProjectProvider');
  return ctx;
}
