import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { Bell } from 'lucide-react';
import { api } from '../lib/api';
import { fmtDateTime } from '../lib/labels';
import type { NotificationItem } from '../lib/types';

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.get<{ items: NotificationItem[]; unread: number }>('/notifications'),
    refetchInterval: 60_000,
  });
  const read = useMutation({
    mutationFn: (id?: string) => api.post(id ? `/notifications/${id}/read` : '/notifications/read-all'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const unread = q.data?.unread ?? 0;
  return (
    <div className="relative" ref={ref}>
      <button className="relative rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700" onClick={() => setOpen((o) => !o)} aria-label={`Thông báo (${unread} chưa đọc)`}>
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold text-white">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-[min(22rem,calc(100vw-2rem))] rounded-lg border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
            <span className="text-sm font-semibold">Thông báo</span>
            {unread > 0 && (
              <button className="text-xs text-brand-700 hover:underline" onClick={() => read.mutate(undefined)}>
                Đánh dấu đã đọc tất cả
              </button>
            )}
          </div>
          <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
            {q.data?.items.length === 0 && <li className="px-3 py-6 text-center text-sm text-slate-500">Không có thông báo</li>}
            {q.data?.items.map((n) => (
              <li key={n.id}>
                <button
                  className={clsx('block w-full px-3 py-2 text-left text-sm hover:bg-slate-50', !n.readAt && 'bg-brand-50/60')}
                  onClick={() => {
                    if (!n.readAt) read.mutate(n.id);
                    setOpen(false);
                    if (n.link) navigate(n.link);
                  }}
                >
                  <div className={clsx('text-slate-800', !n.readAt && 'font-medium')}>{n.message}</div>
                  <div className="mt-0.5 text-xs text-slate-500">{n.project?.code} · {fmtDateTime(n.createdAt)}</div>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
