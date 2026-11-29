/**
 * DỮ LIỆU MẪU THEO LUỒNG NGHIỆP VỤ cho dự án mẫu A — để mở web ra là có đủ trường hợp mà xem / kiểm tra.
 *
 * Khác các script mẫu khác: script này KHÔNG ghi thẳng vào database mà gọi CHÍNH API của hệ thống
 * (chạy trong tiến trình, không cần bật server), đóng vai từng người dùng mẫu (QA/QC, giám sát, CHT, GĐDA).
 * Vì vậy mọi quy tắc nghiệp vụ, lịch sử, nhật ký, thông báo đều đúng như khi người dùng thao tác thật.
 *
 * Tạo ra:
 *  - Hồ sơ: đủ các trạng thái (chưa ký, đã ký, trình duyệt, bị trả về + revision mới, duyệt B + đang lập revision mới).
 *  - Nghiệm thu vật liệu: phiếu đạt đã ký đủ (lô được dùng), phiếu đạt một phần có cách ly / trả hàng chờ CHT xác nhận,
 *    phiếu đang kiểm tra.
 *  - Nghiệm thu lắp đặt (cửa nhôm kính, Block 1): vị trí Hoàn thành; đã trình TVGS chờ kết quả; tư vấn yêu cầu khắc phục;
 *    đạt nội bộ chưa ký; không đạt với lỗi ở các trạng thái; đã khắc phục chờ kiểm tra lại; không đạt lần 1 → đạt lần 2;
 *    đang kiểm tra dở; một lỗi Nghiêm trọng đang chặn trình tư vấn; kiểm tra lắp khung.
 *  - Lỗi: đủ mọi trạng thái, có lỗi quá hạn, lỗi nguồn tư vấn, lỗi hàng loạt do lô vật tư nghi vấn.
 *
 * Chỉ chạy một lần (bỏ qua nếu dự án A đã có lỗi). Chạy riêng: npx tsx prisma/sample-workflow.ts
 */
import request from 'supertest';
import type { PrismaClient } from '@prisma/client';

const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
const PDF = Buffer.from('%PDF-1.4\n%%EOF');
const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD ?? 'Demo@1234';
const MARK = 'Dữ liệu mẫu (tự động)';
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const today = () => new Date().toISOString().slice(0, 10);

type App = ReturnType<typeof import('../src/app.js').createApp>;
type Body = Record<string, unknown>;

class Actor {
  constructor(private app: App, private token: string, public name: string) {}
  private check(r: request.Response, what: string) {
    if (r.status >= 400) throw new Error(`[${this.name}] ${what} → ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  }
  async get(url: string) {
    return this.check(await request(this.app).get(`/api${url}`).set('Authorization', `Bearer ${this.token}`), `GET ${url}`);
  }
  async post(url: string, body: Body = {}) {
    return this.check(await request(this.app).post(`/api${url}`).set('Authorization', `Bearer ${this.token}`).send(body), `POST ${url}`);
  }
  async put(url: string, body: Body = {}) {
    return this.check(await request(this.app).put(`/api${url}`).set('Authorization', `Bearer ${this.token}`).send(body), `PUT ${url}`);
  }
  /** Gửi multipart: payload JSON + file đính kèm. */
  async upload(url: string, payload: Body | null, files: { field?: string; name: string; kind?: 'png' | 'pdf' }[] = [], fields: Record<string, string> = {}) {
    let r = request(this.app).post(`/api${url}`).set('Authorization', `Bearer ${this.token}`);
    if (payload) r = r.field('payload', JSON.stringify(payload));
    for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
    for (const f of files) r = r.attach(f.field ?? 'files', f.kind === 'pdf' ? PDF : PNG, { filename: f.name, contentType: f.kind === 'pdf' ? 'application/pdf' : 'image/png' });
    return this.check(await r, `UPLOAD ${url}`);
  }
}

export async function applySampleWorkflow(prisma: PrismaClient) {
  const project = await prisma.project.findUnique({ where: { code: 'A' } });
  if (!project || project.voidedAt) return null;
  if ((await prisma.defect.count({ where: { projectId: project.id } })) > 0) return null; // đã có dữ liệu luồng

  const { createApp } = await import('../src/app.js');
  const app = createApp();
  const login = async (email: string, password = DEMO_PASSWORD) => {
    const r = await request(app).post('/api/auth/login').send({ email, password });
    if (r.status !== 200) throw new Error(`login ${email}: ${r.status}`);
    return new Actor(app, r.body.token, email.split('@')[0]);
  };
  const qa = await login('qaqc@eurowindow.local');
  const gs = await login('gs@eurowindow.local');
  const cht = await login('cht@eurowindow.local');
  const gd = await login('gdda@eurowindow.local');
  const admin = await login('admin@eurowindow.local', process.env.SEED_ADMIN_PASSWORD ?? 'Admin@123');
  const P = `/projects/${project.id}`;
  const log: string[] = [];

  // ── Cấu hình mẫu của quản trị dự án: ngưỡng cảnh báo, hạn khắc phục theo mức độ
  await admin.put(P, { signWaitDays: 5, approvalWaitDays: 7, defectDueDays: { CRITICAL: 2, MAJOR: 5, MINOR: 10 } });

  // ── Danh mục / đơn vị dùng chung
  const cats = async (type: string) => (await qa.get(`/categories?type=${type}`)).items as { id: string; code: string; name: string }[];
  const [docTypes, sev, defTypes, units, mats, workItems] = await Promise.all(['DOCUMENT_TYPE', 'DEFECT_SEVERITY', 'DEFECT_TYPE', 'UNIT', 'MATERIAL_TYPE', 'WORK_ITEM'].map(cats));
  const byCode = (list: { id: string; code: string }[], code: string) => list.find((x) => x.code === code)!.id;
  const codes = Object.fromEntries(((await qa.get(`${P}/approval-codes`)).items as { code: string; id: string }[]).map((c) => [c.code, c.id]));
  const team = async (name: string) =>
    (await prisma.organization.findFirst({ where: { name, type: 'INSTALLATION_TEAM' } })) ?? (await prisma.organization.create({ data: { name, type: 'INSTALLATION_TEAM' } }));
  const team1 = await team('Đội thi công 1 (mẫu)');
  const team2 = await team('Đội thi công 2 (mẫu)');
  const suppliers = (await qa.get('/organizations?type=SUPPLIER')).items as { id: string; name: string }[];
  const users = (await admin.get('/users?pageSize=100')).items as { id: string; email: string }[];
  const uid = (prefix: string) => users.find((u) => u.email.startsWith(prefix))!.id;

  // ═════════ 1) HỒ SƠ — đủ trạng thái ═════════
  const doc = async (code: string, name: string, type: string) => {
    const d = await qa.post(`${P}/documents`, { code, name, typeId: byCode(docTypes, type), note: MARK });
    const vid = (await qa.get(`${P}/documents/${d.id}`)).document.versions[0].id as string;
    return { id: d.id as string, vid };
  };
  const tr = (vid: string, payload: Body, file = false) => qa.upload(`${P}/document-versions/${vid}/transition`, payload, file ? [{ name: 'van-ban.pdf', kind: 'pdf' }] : []);
  const sign = (vid: string) => tr(vid, { action: 'SIGN', signerName: 'Lê Thị Hồ Sơ', signerRole: 'PREPARED', signedAt: today() });
  const submit = (vid: string) => tr(vid, { action: 'SUBMIT', submittedAt: today(), submittedTo: 'TVGS (mẫu)', transmittalNo: 'TR-MAU' });
  const approve = (vid: string, code: 'A' | 'B') => tr(vid, { action: 'APPROVE', approvalCodeId: codes[code], approverName: 'KS. Tư vấn (mẫu)', approvedAt: today(), approvalComments: code === 'B' ? 'Bổ sung chi tiết liên kết vách — xem ghi chú bản vẽ' : undefined }, true);

  await doc('MAT-KEO-01', 'Hồ sơ vật liệu keo silicone (mẫu)', 'MAT'); // Chưa ký
  await sign((await doc('CO-KINH-01', 'CO kính cường lực lô 11/2026 (mẫu)', 'CO')).vid); // Đã ký
  const sub = await doc('CAT-PK-01', 'Catalogue phụ kiện cửa (mẫu)', 'CAT');
  await sign(sub.vid);
  await submit(sub.vid); // Trình duyệt
  const rej = await doc('SD-MAU-LANCAN', 'Bản vẽ lan can kính (mẫu)', 'SD');
  await sign(rej.vid);
  await submit(rej.vid);
  await tr(rej.vid, { action: 'REJECT', approvalCodeId: codes.C, rejectedAt: today(), rejectedByName: 'TVGS (mẫu)', rejectionNote: 'Sai chi tiết chân trụ lan can' });
  await qa.post(`${P}/documents/${rej.id}/revisions`); // Bị trả về → Rev.01 Chưa ký
  const vach = await doc('SD-MAU-VACH', 'Bản vẽ vách kính sảnh (mẫu)', 'SD');
  await sign(vach.vid);
  await submit(vach.vid);
  await approve(vach.vid, 'B');
  await qa.post(`${P}/documents/${vach.id}/revisions`); // Duyệt B + đang lập Rev.01
  const matNhom = await doc('MAT-NHOM-MAU', 'Hồ sơ vật liệu nhôm và kính (mẫu)', 'MAT');
  await sign(matNhom.vid);
  await submit(matNhom.vid);
  await approve(matNhom.vid, 'A');
  log.push('Hồ sơ: 6 hồ sơ ở các trạng thái');

  // ═════════ 2) NGHIỆM THU VẬT LIỆU ═════════
  const unit = (c: string) => byCode(units, c);
  const mat = (c: string) => byCode(mats, c);
  const mi = async (lines: Body[], supplier: number) =>
    (await qa.post(`${P}/material-inspections`, { supplierId: suppliers[supplier % suppliers.length]?.id, deliveryNoteNo: `PGH-MAU-${Math.floor(Math.random() * 900 + 100)}`, supplierRep: 'Đại diện NCC (mẫu)', supervisorRep: 'TVGS (mẫu)', note: MARK, lines })).id as string;
  const lineIds = async (id: string) => ((await qa.get(`${P}/material-inspections/${id}`)).inspection.lines as { id: string }[]).map((l) => l.id);
  const res = (lineId: string, body: Body) => qa.post(`${P}/material-lines/${lineId}/result`, { confirm: true, ...body });
  const signMi = (id: string, signRole: string, signerName: string) => qa.upload(`${P}/material-inspections/${id}/signatures`, { signerName, signRole, signedAt: today() });

  const m1 = await mi([{ materialTypeId: mat('AL'), materialName: 'Thanh nhôm hệ 55 – cánh', materialCode: 'AL55-C', unitId: unit('CAY'), deliveredQty: 80, lotNo: 'AL-2611-02' }, { materialTypeId: mat('HW'), materialName: 'Bản lề 3D', materialCode: 'HW-BL3D', unitId: unit('BO'), deliveredQty: 60, lotNo: 'HW-2611-01' }], 0);
  const [m1a, m1b] = await lineIds(m1);
  await res(m1a, { result: 'PASSED', passedQty: 80, failedQty: 0 });
  await res(m1b, { result: 'PASSED', passedQty: 60, failedQty: 0 });
  await qa.post(`${P}/material-inspections/${m1}/references`, { documentVersionId: matNhom.vid });
  await qa.post(`${P}/material-inspections/${m1}/conclude`, { status: 'PASSED', confirm: true });
  await qa.post(`${P}/material-inspections/${m1}/minutes`);
  await signMi(m1, 'PREPARED', 'Lê Thị Hồ Sơ');
  await signMi(m1, 'SUPPLIER_REP', 'Đại diện NCC (mẫu)');
  await signMi(m1, 'SUPERVISOR', 'KS. Tư vấn (mẫu)'); // Đã ký đủ → lô được phép sử dụng

  const m2 = await mi([{ materialTypeId: mat('GLASS'), materialName: 'Kính hộp 5+9A+5', materialCode: 'GL-HOP', unitId: unit('TAM'), deliveredQty: 30, lotNo: 'GL-2611-09' }], 1);
  const [m2a] = await lineIds(m2);
  await res(m2a, { result: 'FAILED', passedQty: 26, failedQty: 4, resultNote: 'Mẻ cạnh 2 tấm, đọng hơi 2 tấm' });
  const ret = await qa.post(`${P}/material-lines/${m2a}/dispositions`, { type: 'RETURN', quantity: 2, returnDate: today(), returnDocNo: 'PT-MAU-01' });
  const quar = await qa.post(`${P}/material-lines/${m2a}/dispositions`, { type: 'QUARANTINE', quantity: 2, quarantineLocation: 'Kho tầng hầm', reason: 'Chờ NCC kiểm tra đọng hơi', deadline: daysAgo(-5) });
  await qa.upload(`${P}/dispositions/${quar.id}/confirm`, {}); // QA/QC xác nhận cách ly; trả hàng chờ CHT xác nhận
  void ret;
  await qa.post(`${P}/material-inspections/${m2}/references`, { documentVersionId: matNhom.vid });
  await qa.post(`${P}/material-inspections/${m2}/conclude`, { status: 'PARTIAL', confirm: true });

  const m3 = await mi([{ materialTypeId: mat('GASKET'), materialName: 'Gioăng EPDM', materialCode: 'GS-EPDM', unitId: unit('M'), deliveredQty: 500, lotNo: 'GS-2611-04' }, { materialTypeId: mat('FIX'), materialName: 'Vít inox M5', materialCode: 'FIX-M5', unitId: unit('CAI'), deliveredQty: 2000, lotNo: 'FX-2611-01' }], 2);
  await res((await lineIds(m3))[0], { result: 'PASSED', passedQty: 500, failedQty: 0 }); // Đang kiểm tra
  log.push('Vật liệu: 3 phiếu (đạt ký đủ / đạt một phần có cách ly / đang kiểm tra)');

  // ═════════ 3) NGHIỆM THU LẮP ĐẶT + LỖI ═════════
  const cua = byCode(workItems, 'CUA');
  const drawing = ((await qa.get(`${P}/approved-versions?typeCodes=SD&search=SD-MAU-CUA`)).items as { id: string }[])[0];
  if (!drawing) throw new Error('Thiếu bản vẽ mẫu SD-MAU-CUA — chạy sample-checklists trước');
  const block1 = ((await qa.get(`${P}/tree`)).tree as { id: string; code: string }[]).find((b) => b.code === '1')!;
  const pool = ((await qa.get(`${P}/positions?blockId=${block1.id}&workItemId=${cua}&constructionStatus=INSTALLED&qualityStatus=NOT_INSPECTED&pageSize=200`)).items as { id: string; code: string }[]);
  if (pool.length < 26) throw new Error(`Cần ít nhất 26 vị trí cửa đã lắp ở Block 1 (có ${pool.length})`);
  const take = (n: number) => pool.splice(0, n);

  const requestInternal = async (ps: { id: string }[]) => {
    for (const p of ps) await gs.post(`${P}/positions/${p.id}/quality`, { action: 'REQUEST_INTERNAL' });
  };
  const newInspection = async (stage: string, ps: { id: string }[], teamId: string) =>
    (await qa.post(`${P}/installation-inspections`, { stage, workItemId: cua, positionIds: ps.map((p) => p.id), drawingVersionId: drawing.id, teamId, note: MARK })).id as string;
  type Round = { id: string; positionId: string; roundNo: number; kind: string; result: string; items: { id: string; templateItemId: string }[] };
  const rounds = async (inspId: string) => (await qa.get(`${P}/installation-inspections/${inspId}`)).inspection as { rounds: Round[]; template: { items: { id: string; resultType: string; photoRequired: boolean }[] } | null };
  /** Điền checklist một lần kiểm tra; failIdx = các tiêu chí không đạt. */
  const fill = async (r: Round, tpl: { id: string; resultType: string; photoRequired: boolean }[], failIdx: number[] = []) => {
    const items = r.items.map((it, i) => {
      const t = tpl.find((x) => x.id === it.templateItemId)!;
      return { templateItemId: it.templateItemId, passed: !failIdx.includes(i), measuredValue: t.resultType === 'PASS_FAIL' ? null : failIdx.includes(i) ? 6 : 1.5, note: failIdx.includes(i) ? 'Lệch so với bản vẽ' : null };
    });
    await gs.put(`${P}/inspection-rounds/${r.id}/items`, { items });
    for (const it of r.items) if (tpl.find((x) => x.id === it.templateItemId)!.photoRequired) await gs.upload(`${P}/attachments`, null, [{ name: 'anh-kiem-tra.png' }], { entityType: 'inspection_item', entityId: it.id, kind: 'DURING' });
  };
  const conclude = (r: Round, result: 'PASS' | 'FAIL', note?: string) => qa.post(`${P}/inspection-rounds/${r.id}/conclude`, { result, confirm: true, note });
  const defect = async (who: Actor, positionId: string, body: Body) => (await who.upload(`${P}/defects`, { positionId, ...body }, [{ name: 'anh-loi.png' }])).id as string;
  const dAct = (who: Actor, id: string, body: Body, file?: 'png' | 'pdf') => who.upload(`${P}/defects/${id}/transition`, body, file ? [{ name: file === 'png' ? 'sau-khac-phuc.png' : 'bb-tvgs.pdf', kind: file }] : []);
  const assign = (id: string, teamId: string, due?: string) => qa.put(`${P}/defects/${id}`, { responsibleOrgId: teamId, assigneeId: uid('gs'), ...(due ? { dueDate: due } : {}) });
  /** Lỗi đi tới trạng thái mong muốn qua đúng các bước. */
  const driveDefect = async (id: string, to: 'NEW' | 'REPORTED' | 'IN_PROGRESS' | 'AWAITING_RECHECK' | 'FIXED' | 'CLOSED', teamId: string, due?: string) => {
    if (to === 'NEW') return;
    await assign(id, teamId, due);
    await dAct(qa, id, { action: 'REPORT' });
    if (to === 'REPORTED') return;
    await dAct(cht, id, { action: 'START' });
    if (to === 'IN_PROGRESS') return;
    await dAct(gs, id, { action: 'SUBMIT_FIX', fixMeasure: 'Căn chỉnh lại, bổ sung vít, bơm keo bù' }, 'png');
    if (to === 'AWAITING_RECHECK') return;
    await dAct(qa, id, { action: 'RECHECK', recheckResult: 'PASS', note: 'Đã kiểm tra lại đạt' });
    if (to === 'FIXED') return;
    await dAct(qa, id, { action: 'CLOSE' });
  };
  const signInst = (id: string, signRole: string, signerName: string) => qa.upload(`${P}/installation-inspections/${id}/signatures`, { signerName, signRole, signedAt: today() });
  const major = byCode(sev, 'MAJOR');
  const minor = byCode(sev, 'MINOR');
  const critical = byCode(sev, 'CRITICAL');
  const dt = (code: string) => defTypes.find((t) => t.code === code)?.id;

  // Nhóm A (6): Hoàn thành — nội bộ đạt, ký đủ; tư vấn đạt, ký đủ
  const gA = take(6);
  await requestInternal(gA);
  const iA = await newInspection('INTERNAL', gA, team1.id);
  let d = await rounds(iA);
  for (const r of d.rounds) {
    await fill(r, d.template!.items);
    await conclude(r, 'PASS');
  }
  await qa.post(`${P}/installation-inspections/${iA}/minutes`);
  await signInst(iA, 'PREPARED', 'Lê Thị Hồ Sơ');
  await signInst(iA, 'CHECKED', 'Trần Văn Chỉ Huy');
  // Nhóm B (4) cũng đạt nội bộ cùng phiếu riêng, để trình tư vấn cùng nhóm A
  const gB = take(4);
  await requestInternal(gB);
  const iB = await newInspection('INTERNAL', gB, team1.id);
  d = await rounds(iB);
  for (const r of d.rounds) {
    await fill(r, d.template!.items);
    await conclude(r, 'PASS');
  }
  await qa.post(`${P}/installation-inspections/${iB}/minutes`);
  await signInst(iB, 'PREPARED', 'Lê Thị Hồ Sơ');
  await signInst(iB, 'CHECKED', 'Trần Văn Chỉ Huy');
  // Nhóm C (2): đạt nội bộ → tư vấn yêu cầu khắc phục
  const gC = take(2);
  await requestInternal(gC);
  const iC = await newInspection('INTERNAL', gC, team2.id);
  d = await rounds(iC);
  for (const r of d.rounds) {
    await fill(r, d.template!.items);
    await conclude(r, 'PASS');
  }
  await qa.post(`${P}/installation-inspections/${iC}/minutes`);
  await signInst(iC, 'PREPARED', 'Lê Thị Hồ Sơ');
  await signInst(iC, 'CHECKED', 'Trần Văn Chỉ Huy');

  // Phiếu tư vấn 1: nhóm A → Đạt TVGS, ký đủ các bên → HOÀN THÀNH
  const sA = await newInspection('SUPERVISOR', gA, team1.id);
  await qa.post(`${P}/installation-inspections/${sA}/submit`, { submittedAt: today() });
  d = await rounds(sA);
  for (const [i, r] of d.rounds.entries()) await qa.upload(`${P}/inspection-rounds/${r.id}/supervisor-result`, { result: 'PASS' }, i === 0 ? [{ name: 'bien-ban-tvgs.pdf', kind: 'pdf' }] : []);
  await qa.post(`${P}/installation-inspections/${sA}/minutes`);
  await signInst(sA, 'PREPARED', 'Lê Thị Hồ Sơ');
  await signInst(sA, 'SUPERVISOR', 'KS. Tư vấn (mẫu)');
  // Phiếu tư vấn 2: nhóm B → đã trình, chờ kết quả tư vấn
  const sB = await newInspection('SUPERVISOR', gB, team1.id);
  await qa.post(`${P}/installation-inspections/${sB}/submit`, { submittedAt: today() });
  // Phiếu tư vấn 3: nhóm C → tư vấn yêu cầu khắc phục, lỗi nguồn tư vấn (đã báo cáo / đang khắc phục)
  const sC = await newInspection('SUPERVISOR', gC, team2.id);
  await qa.post(`${P}/installation-inspections/${sC}/submit`, { submittedAt: today() });
  d = await rounds(sC);
  for (const [i, r] of d.rounds.entries()) {
    const id = await defect(qa, r.positionId, { roundId: r.id, source: 'SUPERVISOR', severityId: minor, typeId: dt('FINISH'), description: 'TVGS: khe hở gioăng không đều, vệ sinh lại khung' });
    await qa.upload(`${P}/inspection-rounds/${r.id}/supervisor-result`, { result: 'FAIL', note: 'Theo biên bản TVGS' }, i === 0 ? [{ name: 'bien-ban-tvgs-yeu-cau.pdf', kind: 'pdf' }] : []);
    await driveDefect(id, i === 0 ? 'REPORTED' : 'IN_PROGRESS', team2.id);
  }

  // Nhóm D (3): đạt nội bộ, biên bản đã lập chưa ký; 1 vị trí có lỗi Nghiêm trọng đang chặn trình tư vấn
  const gD = take(3);
  await requestInternal(gD);
  const iD = await newInspection('INTERNAL', gD, team2.id);
  d = await rounds(iD);
  for (const r of d.rounds) {
    await fill(r, d.template!.items);
    await conclude(r, 'PASS');
  }
  await qa.post(`${P}/installation-inspections/${iD}/minutes`);
  const crit = await defect(qa, gD[0].id, { severityId: critical, typeId: dt('FRAME_PLUMB'), description: 'Phát hiện nứt kính cánh khi bàn giao mặt bằng hoàn thiện', locationNote: 'Cánh trái, góc dưới' });
  await driveDefect(crit, 'IN_PROGRESS', team2.id);

  // Nhóm E (4): KHÔNG ĐẠT lần 1 — lỗi ở các trạng thái (mới / đã báo cáo quá hạn / đang khắc phục / chờ kiểm tra lại)
  const gE = take(4);
  await requestInternal(gE);
  const iE = await newInspection('INTERNAL', gE, team1.id);
  d = await rounds(iE);
  const eStates = ['NEW', 'REPORTED', 'IN_PROGRESS', 'AWAITING_RECHECK'] as const;
  for (const [i, r] of d.rounds.entries()) {
    await fill(r, d.template!.items, [1]);
    const overdue = i === 1;
    const id = await defect(gs, r.positionId, {
      roundId: r.id,
      templateItemId: r.items[1].templateItemId,
      severityId: i === 2 ? minor : major,
      typeId: dt(i % 2 ? 'MISSING_SCREW' : 'FRAME_PLUMB'),
      description: ['Khung không thẳng đứng', 'Thiếu vít liên kết khung với tường', 'Khe hở kỹ thuật không đều', 'Lỗi bơm keo góc trên'][i],
      measuredValue: 6,
      ...(overdue ? { detectedAt: daysAgo(12) } : {}),
    });
    await conclude(r, 'FAIL', 'Có tiêu chí không đạt');
    await driveDefect(id, eStates[i], team1.id, overdue ? daysAgo(4) : undefined);
  }

  // Nhóm F (2): không đạt → lỗi đã chờ kiểm tra lại → vị trí "Đã khắc phục – chờ kiểm tra lại", lần 2 đang mở
  const gF = take(2);
  await requestInternal(gF);
  const iF = await newInspection('INTERNAL', gF, team2.id);
  d = await rounds(iF);
  for (const [i, r] of d.rounds.entries()) {
    await fill(r, d.template!.items, [3]);
    const id = await defect(gs, r.positionId, { roundId: r.id, templateItemId: r.items[3].templateItemId, severityId: major, typeId: dt('SEALANT'), description: 'Keo, gioăng hoàn thiện chưa đạt' });
    await conclude(r, 'FAIL');
    await driveDefect(id, 'AWAITING_RECHECK', team2.id);
    await cht.post(`${P}/inspection-rounds/${r.id}/report-fix`, { fixNote: 'Đã bơm lại keo, thay gioăng' });
    await qa.post(`${P}/inspection-rounds/${r.id}/recheck`);
    // Vị trí thứ nhất: QA/QC đã kiểm tra lại lỗi đạt → lỗi "Đã khắc phục" (chưa đóng), lần kiểm tra 2 đang mở
    if (i === 0) await dAct(qa, id, { action: 'RECHECK', recheckResult: 'PASS', note: 'Kiểm tra lại lỗi đạt' });
  }

  // Nhóm G (1): không đạt lần 1 → lỗi đóng → đạt lần 2 (lịch sử hai lần kiểm tra)
  const gG = take(1);
  await requestInternal(gG);
  const iG = await newInspection('INTERNAL', gG, team1.id);
  d = await rounds(iG);
  const g1 = d.rounds[0];
  await fill(g1, d.template!.items, [2]);
  const gDef = await defect(gs, g1.positionId, { roundId: g1.id, templateItemId: g1.items[2].templateItemId, severityId: major, typeId: dt('DOOR_SCRAPE'), description: 'Cửa đóng mở bị cấn sàn' });
  await conclude(g1, 'FAIL');
  await driveDefect(gDef, 'AWAITING_RECHECK', team1.id);
  await cht.post(`${P}/inspection-rounds/${g1.id}/report-fix`, { fixNote: 'Chỉnh bản lề, cắt bổ sung khe dưới' });
  await qa.post(`${P}/inspection-rounds/${g1.id}/recheck`);
  await dAct(qa, gDef, { action: 'RECHECK', recheckResult: 'PASS' });
  await dAct(qa, gDef, { action: 'CLOSE' });
  d = await rounds(iG);
  const g2 = d.rounds.find((r) => r.roundNo === 2)!;
  await fill(g2, d.template!.items);
  await conclude(g2, 'PASS', 'Kiểm tra lại đạt');

  // Nhóm H (3): đang nghiệm thu nội bộ dở (checklist điền một phần)
  const gH = take(3);
  await requestInternal(gH);
  const iH = await newInspection('INTERNAL', gH, team2.id);
  d = await rounds(iH);
  await gs.put(`${P}/inspection-rounds/${d.rounds[0].id}/items`, { items: d.rounds[0].items.slice(0, 2).map((it) => ({ templateItemId: it.templateItemId, passed: true, measuredValue: 1 })) });

  // Nhóm I (1): chờ nghiệm thu nội bộ (chưa lập phiếu)
  await requestInternal(take(1));

  // Lô vật tư nghi vấn: lỗi hàng loạt cho 3 vị trí khác (Mới phát hiện)
  const lot = take(3);
  await qa.upload(`${P}/defects`, { positionIds: lot.map((p) => p.id), source: 'SUSPECT_LOT', severityId: major, typeId: dt('COLOR'), description: 'Nhôm lô AL-2611-02 nghi sai màu so với bản vẽ — kiểm tra từng vị trí' }, [{ name: 'anh-lo-nghi-van.png' }]);

  // Một lỗi đã đóng không gắn phiếu (phát hiện khi đi kiểm tra) + một lỗi đã huỷ (ghi nhầm)
  const extra = take(1)[0];
  const closed = await defect(cht, extra.id, { severityId: minor, typeId: dt('FINISH'), description: 'Bề mặt nhôm trầy xước nhẹ', detectedAt: daysAgo(9) });
  await driveDefect(closed, 'CLOSED', team1.id, daysAgo(2));
  const voided = await defect(gs, extra.id, { severityId: minor, description: 'Ghi nhầm vị trí (mẫu huỷ)' });
  await dAct(cht, voided, { action: 'VOID', reason: 'Ghi nhầm vị trí' });

  // Kiểm tra lắp khung (công đoạn 2) cho vài vị trí đang thi công — một đạt, một không đạt có lỗi
  const frames = ((await qa.get(`${P}/positions?blockId=${block1.id}&workItemId=${cua}&constructionStatus=IN_PROGRESS&pageSize=2`)).items as { id: string }[]);
  if (frames.length === 2) {
    const iFr = await newInspection('FRAME', frames, team1.id);
    d = await rounds(iFr);
    await fill(d.rounds[0], d.template!.items);
    await conclude(d.rounds[0], 'PASS');
    await fill(d.rounds[1], d.template!.items, [2]);
    await defect(gs, d.rounds[1].positionId, { roundId: d.rounds[1].id, templateItemId: d.rounds[1].items[2].templateItemId, severityId: major, typeId: dt('FRAME_PLUMB'), description: 'Khung lệch đứng khi lắp' });
    await conclude(d.rounds[1], 'FAIL');
  }
  log.push('Lắp đặt + lỗi: Hoàn thành, chờ TVGS, TVGS yêu cầu sửa, đạt nội bộ chưa ký, không đạt, chờ kiểm tra lại, đạt lần 2, đang kiểm tra, lỗi hàng loạt');
  void gd;
  return log;
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('prisma/sample-workflow.ts')) {
  const { prisma } = await import('../src/db.js');
  const r = await applySampleWorkflow(prisma);
  console.log(r ? r.join('\n') : 'Bỏ qua: dự án A đã có dữ liệu luồng (hoặc không có dự án A)');
  await prisma.$disconnect();
}
