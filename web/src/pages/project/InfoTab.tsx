import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useProject } from '../../lib/project';
import { useToast } from '../../components/Toast';
import { Button, Card, Field, StatusBadge } from '../../components/ui';
import { PROJECT_STATUS, SIGN_ROLE_LABELS, fmtDate } from '../../lib/labels';
import type { Category, Org, Project } from '../../lib/types';
import { ApprovalCodesCard } from './ApprovalCodesCard';

const toDateInput = (d?: string | null) => (d ? d.slice(0, 10) : '');

export function InfoTab() {
  const { project, projectId, can } = useProject();
  const editable = can('PROJECT_SETTINGS');
  const [editing, setEditing] = useState(false);
  const p = project!;

  return editing ? (
    <ProjectForm project={p} onDone={() => setEditing(false)} projectId={projectId!} />
  ) : (
    <div className="space-y-5">
    <Card title="Thông tin dự án" actions={editable && <Button size="sm" onClick={() => setEditing(true)}>Chỉnh sửa</Button>}>
      <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
        <Row label="Mã dự án" value={p.code} />
        <Row label="Tên dự án" value={p.name} />
        <Row label="Chủ đầu tư" value={p.investor?.name} />
        <Row label="Tổng thầu" value={p.generalContractor?.name} />
        <Row label="Nhà thầu nhôm kính" value={p.facadeContractor?.name} />
        <Row label="Tư vấn giám sát" value={p.supervisor?.name} />
        <Row label="Ngày bắt đầu" value={fmtDate(p.startDate)} />
        <Row label="Ngày kết thúc" value={fmtDate(p.endDate)} />
        <Row label="Trạng thái" value={<StatusBadge map={PROJECT_STATUS} value={p.status} />} />
        <Row label="Quy tắc đặt mã vị trí" value={<code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{p.positionCodeRule}</code>} />
        <Row label="Vai trò ký bắt buộc (biên bản vật liệu)" value={(p.requiredSignRoles?.material_inspection ?? ['PREPARED', 'SUPPLIER_REP', 'SUPERVISOR']).map((r) => SIGN_ROLE_LABELS[r] ?? r).join(', ')} />
        <Row label="Lô vật tư cần tư vấn xác nhận" value={p.lotRequiresSupervisor ? 'Có' : 'Không'} />
        <Row label="Vai trò ký (lắp đặt nội bộ / TVGS)" value={`${(p.requiredSignRoles?.installation_internal ?? ['PREPARED', 'CHECKED']).map((r) => SIGN_ROLE_LABELS[r] ?? r).join(', ')} / ${(p.requiredSignRoles?.installation_supervisor ?? ['PREPARED', 'SUPERVISOR']).map((r) => SIGN_ROLE_LABELS[r] ?? r).join(', ')}`} />
        <Row label="Hạng mục bắt buộc thử nghiệm hiện trường" value={p.fieldTestWorkItems?.length ? p.fieldTestWorkItems.join(', ') : 'Không'} />
        <Row label="Ngưỡng cảnh báo chờ ký" value={p.signWaitDays ? `${p.signWaitDays} ngày` : 'Chưa cấu hình'} />
        <Row label="Ngưỡng cảnh báo chờ duyệt" value={p.approvalWaitDays ? `${p.approvalWaitDays} ngày` : 'Chưa cấu hình'} />
        <Row
          label="Hạn khắc phục lỗi mặc định"
          value={p.defectDueDays && Object.keys(p.defectDueDays).length ? Object.entries(p.defectDueDays).map(([k, v]) => `${k}: ${v} ngày`).join(' · ') : 'Chưa cấu hình'}
        />
        <div className="sm:col-span-2">
          <dt className="text-xs font-medium text-slate-500">Tiêu chuẩn, chỉ dẫn kỹ thuật áp dụng</dt>
          <dd className="mt-0.5 whitespace-pre-line text-slate-800">{p.standards || 'Chưa nhập'}</dd>
        </div>
      </dl>
    </Card>
    <ApprovalCodesCard />
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-slate-800">{value || '—'}</dd>
    </div>
  );
}

export function ProjectForm({ project, projectId, onDone }: { project?: Project; projectId?: string; onDone: (p?: Project) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const orgsQ = useQuery({ queryKey: ['organizations'], queryFn: () => api.get<{ items: Org[] }>('/organizations') });
  const sevQ = useQuery({ queryKey: ['categories', 'DEFECT_SEVERITY'], queryFn: () => api.get<{ items: Category[] }>('/categories', { type: 'DEFECT_SEVERITY', active: true }) });
  const [f, setF] = useState({
    code: project?.code ?? '',
    name: project?.name ?? '',
    investorId: project?.investorId ?? '',
    generalContractorId: project?.generalContractorId ?? '',
    facadeContractorId: project?.facadeContractorId ?? '',
    supervisorId: project?.supervisorId ?? '',
    startDate: toDateInput(project?.startDate),
    endDate: toDateInput(project?.endDate),
    status: project?.status ?? 'ACTIVE',
    standards: project?.standards ?? '',
    signWaitDays: project?.signWaitDays?.toString() ?? '',
    approvalWaitDays: project?.approvalWaitDays?.toString() ?? '',
    positionCodeRule: project?.positionCodeRule ?? 'BL{block}-{floor}-{area}-{product}-{seq:2}',
  });
  const [signRoles, setSignRoles] = useState<string[]>(project?.requiredSignRoles?.material_inspection ?? ['PREPARED', 'SUPPLIER_REP', 'SUPERVISOR']);
  const [lotRequiresSupervisor, setLotRequiresSupervisor] = useState(project?.lotRequiresSupervisor ?? false);
  const [internalRoles, setInternalRoles] = useState<string[]>(project?.requiredSignRoles?.installation_internal ?? ['PREPARED', 'CHECKED']);
  const [supervisorRoles, setSupervisorRoles] = useState<string[]>(project?.requiredSignRoles?.installation_supervisor ?? ['PREPARED', 'SUPERVISOR']);
  const [fieldTestWorkItems, setFieldTestWorkItems] = useState<string[]>(project?.fieldTestWorkItems ?? []);
  const wiQ = useQuery({ queryKey: ['categories', 'WORK_ITEM'], queryFn: () => api.get<{ items: Category[] }>('/categories', { type: 'WORK_ITEM' }) });
  const [due, setDue] = useState<Record<string, string>>({});
  useEffect(() => {
    if (project?.defectDueDays) setDue(Object.fromEntries(Object.entries(project.defectDueDays).map(([k, v]) => [k, String(v)])));
  }, [project?.defectDueDays]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((s) => ({ ...s, [k]: e.target.value }));

  const save = useMutation({
    mutationFn: () => {
      const body = {
        ...f,
        signWaitDays: f.signWaitDays ? Number(f.signWaitDays) : null,
        approvalWaitDays: f.approvalWaitDays ? Number(f.approvalWaitDays) : null,
        requiredSignRoles: { ...(project?.requiredSignRoles ?? {}), material_inspection: signRoles, installation_internal: internalRoles, installation_supervisor: supervisorRoles },
        fieldTestWorkItems,
        lotRequiresSupervisor,
        defectDueDays: Object.fromEntries(Object.entries(due).filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)])),
      };
      return project ? api.put<Project>(`/projects/${projectId}`, body) : api.post<Project>('/projects', body);
    },
    onSuccess: (p) => {
      toast.success(project ? 'Đã cập nhật dự án' : 'Đã tạo dự án');
      qc.invalidateQueries({ queryKey: ['projects'] });
      qc.invalidateQueries({ queryKey: ['project'] });
      onDone(p);
    },
    onError: toast.error,
  });

  const orgSelect = (key: 'investorId' | 'generalContractorId' | 'facadeContractorId' | 'supervisorId', type: string, label: string) => (
    <Field label={label}>
      <select className="input" value={f[key]} onChange={set(key)}>
        <option value="">— Chọn —</option>
        {orgsQ.data?.items
          .filter((o) => o.type === type)
          .map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
      </select>
    </Field>
  );

  return (
    <Card title={project ? 'Chỉnh sửa dự án' : 'Tạo dự án'}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Mã dự án" required>
            <input className="input" value={f.code} onChange={set('code')} required />
          </Field>
          <Field label="Tên dự án" required className="lg:col-span-2">
            <input className="input" value={f.name} onChange={set('name')} required />
          </Field>
          {orgSelect('investorId', 'INVESTOR', 'Chủ đầu tư')}
          {orgSelect('generalContractorId', 'GENERAL_CONTRACTOR', 'Tổng thầu')}
          {orgSelect('facadeContractorId', 'FACADE_CONTRACTOR', 'Nhà thầu nhôm kính')}
          {orgSelect('supervisorId', 'SUPERVISOR', 'Tư vấn giám sát')}
          <Field label="Ngày bắt đầu">
            <input type="date" className="input" value={f.startDate} onChange={set('startDate')} />
          </Field>
          <Field label="Ngày kết thúc">
            <input type="date" className="input" value={f.endDate} onChange={set('endDate')} />
          </Field>
          <Field label="Trạng thái">
            <select className="input" value={f.status} onChange={set('status')}>
              {Object.entries(PROJECT_STATUS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Quy tắc đặt mã vị trí" hint="Token: {block} {floor} {area} {axis} {product} {seq} {seq:2}" className="lg:col-span-2">
            <input className="input font-mono" value={f.positionCodeRule} onChange={set('positionCodeRule')} />
          </Field>
          <Field label="Cảnh báo chờ ký quá (ngày)">
            <input type="number" min={1} className="input" value={f.signWaitDays} onChange={set('signWaitDays')} />
          </Field>
          <Field label="Cảnh báo chờ duyệt quá (ngày)">
            <input type="number" min={1} className="input" value={f.approvalWaitDays} onChange={set('approvalWaitDays')} />
          </Field>
        </div>
        <div>
          <div className="label">Hạn khắc phục lỗi mặc định theo mức độ (ngày) — do quản trị dự án nhập</div>
          <div className="grid gap-3 sm:grid-cols-3">
            {sevQ.data?.items.map((s) => (
              <Field key={s.id} label={s.name}>
                <input type="number" min={0} className="input" value={due[s.code] ?? ''} onChange={(e) => setDue((d) => ({ ...d, [s.code]: e.target.value }))} />
              </Field>
            ))}
          </div>
        </div>
        <div>
          <div className="label">Vai trò ký bắt buộc — biên bản nghiệm thu vật liệu (đủ các vai trò này mới là "Đã ký đủ")</div>
          <div className="flex flex-wrap gap-2">
            {Object.entries(SIGN_ROLE_LABELS).map(([k, v]) => (
              <label key={k} className="flex items-center gap-1.5 rounded border border-slate-200 px-2 py-1 text-sm">
                <input type="checkbox" checked={signRoles.includes(k)} onChange={() => setSignRoles((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]))} />
                {v}
              </label>
            ))}
          </div>
          <label className="mt-2 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={lotRequiresSupervisor} onChange={(e) => setLotRequiresSupervisor(e.target.checked)} />
            Lô vật tư chỉ được dùng khi tư vấn giám sát đã xác nhận đạt
          </label>
        </div>
        {([['Biên bản nghiệm thu lắp đặt nội bộ', internalRoles, setInternalRoles], ['Biên bản nghiệm thu tư vấn giám sát', supervisorRoles, setSupervisorRoles]] as const).map(([title, roles, setRoles]) => (
          <div key={title}>
            <div className="label">Vai trò ký bắt buộc — {title}</div>
            <div className="flex flex-wrap gap-2">
              {Object.entries(SIGN_ROLE_LABELS).map(([k, v]) => (
                <label key={k} className="flex items-center gap-1.5 rounded border border-slate-200 px-2 py-1 text-sm">
                  <input type="checkbox" checked={roles.includes(k)} onChange={() => setRoles(roles.includes(k) ? roles.filter((x) => x !== k) : [...roles, k])} />
                  {v}
                </label>
              ))}
            </div>
          </div>
        ))}
        <div>
          <div className="label">Hạng mục bắt buộc có biên bản thử nghiệm hiện trường trước khi trình tư vấn</div>
          <div className="flex flex-wrap gap-2">
            {wiQ.data?.items.map((w) => (
              <label key={w.id} className="flex items-center gap-1.5 rounded border border-slate-200 px-2 py-1 text-sm">
                <input type="checkbox" checked={fieldTestWorkItems.includes(w.code)} onChange={() => setFieldTestWorkItems((s) => (s.includes(w.code) ? s.filter((x) => x !== w.code) : [...s, w.code]))} />
                {w.name}
              </label>
            ))}
          </div>
        </div>
        <Field label="Tiêu chuẩn, chỉ dẫn kỹ thuật áp dụng" hint="Liên kết tới hồ sơ đã duyệt sẽ có ở giai đoạn 2">
          <textarea className="input min-h-[80px]" value={f.standards} onChange={set('standards')} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => onDone()}>
            Huỷ bỏ
          </Button>
          <Button type="submit" loading={save.isPending}>
            Lưu
          </Button>
        </div>
      </form>
    </Card>
  );
}
