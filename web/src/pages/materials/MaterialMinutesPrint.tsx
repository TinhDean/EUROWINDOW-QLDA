import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { api } from '../../lib/api';
import { useProject } from '../../lib/project';
import { Button, ErrorBox, Spinner } from '../../components/ui';
import { DISPOSITION_STATUS, DISPOSITION_TYPE, LINE_RESULT, MAT_INSPECTION_STATUS, SIGN_ROLE_LABELS, fmtDate, fmtQty } from '../../lib/labels';
import type { MaterialDetail } from './MaterialInspectionDetail';

/** Biên bản nghiệm thu vật liệu đầu vào — bản in A4 (mẫu chuẩn; mẫu riêng của dự án bổ sung ở giai đoạn 6). */
export function MaterialMinutesPrintPage() {
  const { id } = useParams();
  const { projectId, project } = useProject();
  const q = useQuery({ queryKey: ['material-inspection', projectId, id], queryFn: () => api.get<MaterialDetail>(`/projects/${projectId}/material-inspections/${id}`) });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBox error={q.error} />;
  const { inspection: m, references, signatures, requiredRoles } = q.data!;
  const activeSigs = signatures.filter((s) => !s.voidedAt);
  const roles = [...new Set([...requiredRoles, ...activeSigs.map((s) => s.signRole)])];

  return (
    <div className="min-h-screen bg-slate-100 py-6 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-[210mm] justify-end gap-2 px-4 print:hidden">
        <Button icon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>In / Lưu PDF</Button>
      </div>
      <article className="mx-auto max-w-[210mm] bg-white px-[15mm] py-[12mm] text-[13px] leading-relaxed text-black shadow print:shadow-none">
        <header className="flex justify-between text-xs">
          <div>
            <div className="font-bold uppercase">{project?.facadeContractor?.name ?? 'Nhà thầu nhôm kính'}</div>
            <div>Dự án: {project?.code} — {project?.name}</div>
          </div>
          <div className="text-right">
            <div>Số: <b>{m.minutesNo ?? '........'}</b></div>
            <div>Mã phiếu: {m.code}</div>
          </div>
        </header>
        <h1 className="mt-6 text-center text-lg font-bold uppercase">Biên bản nghiệm thu vật liệu đầu vào</h1>
        {m.voidedAt && <p className="text-center font-bold text-red-700">ĐÃ HUỶ — {m.voidReason}</p>}
        <section className="mt-4 grid grid-cols-2 gap-x-6 gap-y-1">
          <div>Ngày nghiệm thu: <b>{fmtDate(m.inspectionDate)}</b></div>
          <div>Block nhận vật tư: {m.block ? `Block ${m.block.code}` : 'Toàn dự án'}</div>
          <div>Nhà cung cấp: <b>{m.supplier?.name ?? '—'}</b></div>
          <div>Số phiếu giao hàng: {m.deliveryNoteNo ?? '—'}</div>
          <div>Người kiểm tra: {m.inspector?.fullName ?? '—'}</div>
          <div>Đại diện nhà cung cấp: {m.supplierRep ?? '—'}</div>
          <div>Tư vấn giám sát: {m.supervisorRep ?? '—'}</div>
        </section>

        <h2 className="mt-5 font-bold">1. Hồ sơ đối chiếu (đã ký duyệt)</h2>
        <table className="mt-1 w-full border-collapse text-xs [&_td]:border [&_td]:border-black [&_td]:px-1.5 [&_td]:py-1 [&_th]:border [&_th]:border-black [&_th]:px-1.5 [&_th]:py-1">
          <thead>
            <tr><th>Mã hồ sơ</th><th>Tên hồ sơ</th><th>Loại</th><th>Rev.</th><th>Mã duyệt</th><th>Ý kiến kèm theo</th></tr>
          </thead>
          <tbody>
            {references.length === 0 && <tr><td colSpan={6} className="text-center">—</td></tr>}
            {references.map((r) => (
              <tr key={r.id}>
                <td>{r.version?.document.code}</td>
                <td>{r.version?.document.name}</td>
                <td>{r.version?.document.type.name}</td>
                <td className="text-center">{r.version?.revision}</td>
                <td className="text-center">{r.version?.approvalCode}</td>
                <td>{r.version?.approvalComments ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h2 className="mt-5 font-bold">2. Kết quả kiểm tra vật tư</h2>
        <table className="mt-1 w-full border-collapse text-xs [&_td]:border [&_td]:border-black [&_td]:px-1.5 [&_td]:py-1 [&_th]:border [&_th]:border-black [&_th]:px-1.5 [&_th]:py-1">
          <thead>
            <tr><th>TT</th><th>Tên vật tư / mã</th><th>Quy cách</th><th>ĐVT</th><th>SL giao</th><th>Đạt</th><th>Không đạt</th><th>Mã lô</th><th>Kết quả</th></tr>
          </thead>
          <tbody>
            {m.lines.map((l, i) => (
              <tr key={l.id}>
                <td className="text-center">{i + 1}</td>
                <td>{l.materialName}{l.materialCode ? ` (${l.materialCode})` : ''}</td>
                <td>{l.specification ?? ''}</td>
                <td className="text-center">{l.unit?.name ?? ''}</td>
                <td className="text-right">{fmtQty(l.deliveredQty)}</td>
                <td className="text-right">{fmtQty(l.passedQty)}</td>
                <td className="text-right">{fmtQty(l.failedQty)}</td>
                <td>{l.lotNo ?? ''}</td>
                <td>{LINE_RESULT[l.result]?.label}{l.resultNote ? ` — ${l.resultNote}` : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {m.lines.some((l) => (l.dispositions ?? []).some((d) => d.status !== 'VOIDED')) && (
          <>
            <h2 className="mt-5 font-bold">3. Hướng xử lý phần không đạt</h2>
            <ul className="mt-1 list-disc pl-5">
              {m.lines.flatMap((l) =>
                (l.dispositions ?? [])
                  .filter((d) => d.status !== 'VOIDED')
                  .map((d) => (
                    <li key={d.id}>
                      {l.materialName}: {DISPOSITION_TYPE[d.type].label} {fmtQty(d.quantity)} {l.unit?.name ?? ''}
                      {d.type === 'QUARANTINE' && ` tại ${d.quarantineLocation}, hạn ${fmtDate(d.deadline)}`}
                      {d.type === 'CONDITIONAL' && ` — điều kiện: ${d.conditions}; phạm vi: ${d.usageScope}`}
                      {d.type === 'RETURN' && ` — chứng từ ${d.returnDocNo}`} ({DISPOSITION_STATUS[d.status].label}
                      {d.confirmedByName ? `: ${d.confirmedByName}` : ''})
                    </li>
                  )),
              )}
            </ul>
          </>
        )}

        <h2 className="mt-5 font-bold">Kết luận</h2>
        <p>
          Kết quả kiểm tra: <b>{MAT_INSPECTION_STATUS[m.inspectionStatus].label}</b>
          {m.conclusionNote ? `. ${m.conclusionNote}` : ''}
        </p>

        <section className="mt-8 grid gap-6 text-center" style={{ gridTemplateColumns: `repeat(${Math.min(roles.length, 4)}, minmax(0, 1fr))` }}>
          {roles.map((r) => {
            const s = activeSigs.find((x) => x.signRole === r);
            return (
              <div key={r}>
                <div className="font-bold uppercase">{SIGN_ROLE_LABELS[r] ?? r}</div>
                <div className="text-xs italic">(Ký, ghi rõ họ tên)</div>
                <div className="h-20" />
                <div className="font-semibold">{s?.signerName ?? ''}</div>
                {s && <div className="text-xs">{s.organization} · {fmtDate(s.signedAt)}</div>}
              </div>
            );
          })}
        </section>
      </article>
    </div>
  );
}
