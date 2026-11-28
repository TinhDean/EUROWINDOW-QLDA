import { Construction } from 'lucide-react';
import { PageHeader } from '../components/ui';

/** Phân hệ thuộc giai đoạn sau — hiển thị rõ chưa triển khai, không dựng giao diện minh hoạ. */
export function PlaceholderPage({ title, phase, description }: { title: string; phase: number; description: string }) {
  return (
    <div>
      <PageHeader title={title} />
      <div className="card flex flex-col items-center px-6 py-14 text-center">
        <Construction className="h-10 w-10 text-slate-300" />
        <p className="mt-3 text-sm font-medium text-slate-700">Phân hệ thuộc giai đoạn {phase}, chưa được triển khai</p>
        <p className="mt-1 max-w-lg text-sm text-slate-500">{description}</p>
      </div>
    </div>
  );
}
