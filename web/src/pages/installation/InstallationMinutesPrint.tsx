import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { api } from '../../lib/api';
import { useProject } from '../../lib/project';
import { Button, ErrorBox, Spinner } from '../../components/ui';
import { ROUND_RESULT, SIGN_ROLE_LABELS, STAGE, fmtDate } from '../../lib/labels';
import type { InspectionRound, InstallationInspection, Signature, SourceVersion } from '../../lib/types';

interface Detail {
  inspection: InstallationInspection;
  drawing: SourceVersion | null;
  method: SourceVersion | null;
  signatures: Signature[];
  requiredRoles: string[];
}

/** Biên bản nghiệm thu lắp đặt — bản in A4 (HTML). Không sinh PDF ở server; trình duyệt "Lưu thành PDF" khi cần. */
export function InstallationMinutesPrintPage() {
  const { id } = useParams();
  const { projectId, project } = useProject();
  const q = useQuery({ queryKey: ['installation-inspection', projectId, id], queryFn: () => api.get<Detail>(`/projects/${projectId}/installation-inspections/${id}`) });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBox error={q.error} />;
  const { inspection: m, drawing, method, signatures, requiredRoles } = q.data!;
  const latest = new Map<string, InspectionRound>();
  for (const r of m.rounds) latest.set(r.positionId, r);
  const tItems = m.template?.items ?? [];
  const active = signatures.filter((s) => !s.voidedAt);
  const roles = [...new Set([...requiredRoles, ...active.map((s) => s.signRole)])];
  const td = '[&_td]:border [&_td]:border-black [&_td]:px-1.5 [&_td]:py-1 [&_th]:border [&_th]:border-black [&_th]:px-1.5 [&_th]:py-1';
  return (
    <div className="min-h-screen bg-slate-100 py-6 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-[210mm] justify-end px-4 print:hidden">
        <Button icon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>In / Lưu PDF</Button>
      </div>
      <article className="mx-auto max-w-[210mm] bg-white px-[15mm] py-[12mm] text-[12.5px] leading-relaxed text-black shadow print:shadow-none">
        <header className="flex justify-between text-xs">
          <div>
            <div className="font-bold uppercase">{project?.facadeContractor?.name ?? 'Nhà thầu nhôm kính'}</div>
            <div>Dự án: {project?.code} — {project?.name}</div>
          </div>
          <div className="text-right">
            <div>Số: <b>{m.minutesNo}</b></div>
            <div>Mã phiếu: {m.code}</div>
          </div>
        </header>
        <h1 className="mt-6 text-center text-lg font-bold uppercase">Biên bản {STAGE[m.stage].label.toLowerCase()}</h1>
        {m.voidedAt && <p className="text-center font-bold">ĐÃ HUỶ — {m.voidReason}</p>}
        <section className="mt-4 grid grid-cols-2 gap-x-6 gap-y-1">
          <div>Hạng mục: <b>{m.workItem.name}</b></div>
          <div>Ngày kiểm tra: <b>{fmtDate(m.inspectionDate)}</b></div>
          <div>Đội thi công: {m.team?.name ?? '—'}</div>
          <div>Người kiểm tra: {m.inspector?.fullName ?? '—'}</div>
          <div>Bản vẽ: {drawing ? `${drawing.document.code} Rev.${drawing.revision}` : '—'}</div>
          <div>Biện pháp: {method ? `${method.document.code} Rev.${method.revision}` : '—'}</div>
          {m.submittedAt && <div>Ngày trình tư vấn: {fmtDate(m.submittedAt)}</div>}
          {m.template && <div>Checklist: {m.template.name} (phiên bản {m.template.version})</div>}
        </section>
        <h2 className="mt-5 font-bold">Kết quả theo vị trí</h2>
        <table className={`mt-1 w-full border-collapse text-xs ${td}`}>
          <thead>
            <tr><th>TT</th><th>Vị trí</th><th>Lần</th>{tItems.map((t) => <th key={t.id} className="text-[10px]">{t.name}{t.unit ? ` (${t.unit})` : ''}</th>)}<th>Kết luận</th></tr>
          </thead>
          <tbody>
            {[...latest.values()].map((r, i) => (
              <tr key={r.id}>
                <td className="text-center">{i + 1}</td>
                <td className="font-mono">{r.position.code}</td>
                <td className="text-center">{r.kind === 'SUPERVISOR' ? 'TVGS' : r.roundNo}</td>
                {tItems.map((t) => {
                  const it = r.items.find((x) => x.templateItemId === t.id);
                  return <td key={t.id} className="text-center">{it ? `${it.measuredValue ?? ''}${it.measuredValue != null ? ' ' : ''}${it.passed == null ? '' : it.passed ? 'Đ' : 'KĐ'}` : ''}</td>;
                })}
                <td>{ROUND_RESULT[r.result].label}{r.note ? ` — ${r.note}` : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-1 text-[10px]">Đ: đạt · KĐ: không đạt. Tiêu chí, giá trị yêu cầu và dung sai lấy từ checklist mẫu có nguồn của dự án.</p>
        <section className="mt-8 grid gap-6 text-center" style={{ gridTemplateColumns: `repeat(${Math.min(Math.max(roles.length, 1), 4)}, minmax(0, 1fr))` }}>
          {roles.map((r) => {
            const s = active.find((x) => x.signRole === r);
            return (
              <div key={r}>
                <div className="font-bold uppercase">{SIGN_ROLE_LABELS[r] ?? r}</div>
                <div className="text-xs italic">(Ký, ghi rõ họ tên)</div>
                <div className="h-20" />
                <div className="font-semibold">{s?.signerName ?? ''}</div>
                {s && <div className="text-xs">{fmtDate(s.signedAt)}</div>}
              </div>
            );
          })}
        </section>
      </article>
    </div>
  );
}
