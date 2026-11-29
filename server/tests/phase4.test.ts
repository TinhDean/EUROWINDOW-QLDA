import { beforeAll, describe, expect, it } from 'vitest';
import { api, buildImportFile, setupProject } from './helpers.js';
import { missingForRoundConclusion, suggestFromMeasurement, validateTemplateItem } from '../src/lib/installationWorkflow.js';
import { prisma } from '../src/db.js';

type Api = ReturnType<typeof api>;
let P: string;
let admin: Api, qaqc: Api, cht: Api, gs: Api;
let codes: Record<string, string>;
let types: Record<string, string>;
let workItemCUA: string;
let drawingVid: string;
let specVid: string;
let positions: { id: string; code: string }[];
const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
const pdf = Buffer.from('%PDF-1.4\n%%EOF');
const today = new Date().toISOString().slice(0, 10);
const base = () => `/api/projects/${P}`;

async function approvedDoc(code: string, typeCode: string) {
  const r = await qaqc.post(`${base()}/documents`, { code, name: code, typeId: types[typeCode] });
  const vid = (await qaqc.get(`${base()}/documents/${r.body.id}`)).body.document.versions[0].id as string;
  const tr = (payload: object, file = false) => {
    const x = qaqc.upload(`${base()}/document-versions/${vid}/transition`).field('payload', JSON.stringify(payload));
    return file ? x.attach('files', pdf, { filename: 'a.pdf', contentType: 'application/pdf' }) : x;
  };
  await tr({ action: 'SIGN', signerName: 'A', signerRole: 'PREPARED', signedAt: today });
  await tr({ action: 'SUBMIT', submittedAt: today, submittedTo: 'TVGS' });
  await tr({ action: 'APPROVE', approvalCodeId: codes.A, approverName: 'TV', approvedAt: today }, true);
  return { id: r.body.id as string, vid };
}

const photo = (u: Api, entityType: string, entityId: string, kind = 'DURING') =>
  u.upload(`${base()}/attachments`).field('entityType', entityType).field('entityId', entityId).field('kind', kind).attach('files', png, { filename: 'anh.png', contentType: 'image/png' });
const setStatus = (u: Api, id: string, field: string, to: string) => u.post(`${base()}/positions/${id}/status`, { field, to });
const getInsp = (id: string) => qaqc.get(`${base()}/installation-inspections/${id}`);
const roundsOf = async (id: string, positionId: string) => (await getInsp(id)).body.inspection.rounds.filter((r: { positionId: string }) => r.positionId === positionId);
const sign = (id: string, signRole: string) => qaqc.upload(`${base()}/installation-inspections/${id}/signatures`).field('payload', JSON.stringify({ signerName: `Ký ${signRole}`, signRole, signedAt: today }));
const position = async (id: string) => (await qaqc.get(`${base()}/positions/${id}`)).body.position;
let severityMajor: string;
let gsUserId: string;

/** Ghi lỗi cho một lần kiểm tra (giai đoạn 5: "Không đạt" phải có lỗi được ghi nhận). */
async function recordDefect(u: Api, positionId: string, roundId: string, source = 'INTERNAL') {
  const r = await u
    .upload(`${base()}/defects`)
    .field('payload', JSON.stringify({ positionId, roundId, source, severityId: severityMajor, description: 'Khung lệch, thiếu vít' }))
    .attach('files', png, { filename: 'loi.png', contentType: 'image/png' });
  expect(r.status).toBe(201);
  return r.body.id as string;
}
const defectAct = (u: Api, id: string, payload: object, file = false) => {
  const x = u.upload(`${base()}/defects/${id}/transition`).field('payload', JSON.stringify(payload));
  return file ? x.attach('files', png, { filename: 'sau-khac-phuc.png', contentType: 'image/png' }) : x;
};
/** Lỗi đi tới "Chờ kiểm tra lại": giao việc → bắt đầu → báo đã khắc phục (có ảnh). */
async function fixDefect(id: string) {
  expect((await qaqc.put(`${base()}/defects/${id}`, { responsibleText: 'Đội thi công 1', assigneeId: gsUserId, dueDate: today })).status).toBe(200);
  expect((await defectAct(qaqc, id, { action: 'REPORT' })).status).toBe(200);
  expect((await defectAct(cht, id, { action: 'START' })).status).toBe(200);
  expect((await defectAct(gs, id, { action: 'SUBMIT_FIX', fixMeasure: 'Căn chỉnh, bổ sung vít' }, true)).status).toBe(200);
}

/** Điền đủ checklist một lần kiểm tra (đạt hết, hoặc làm một tiêu chí không đạt). */
async function fillRound(round: { id: string; items: { id: string; templateItemId: string }[] }, failFirst = false) {
  const items = round.items.map((it, i) => ({ templateItemId: it.templateItemId, measuredValue: 2, passed: !(failFirst && i === 0), note: failFirst && i === 0 ? 'Khung lệch, thiếu vít' : null }));
  expect((await gs.put(`${base()}/inspection-rounds/${round.id}/items`, { items })).status).toBe(200);
  for (const it of round.items) await photo(gs, 'inspection_item', it.id);
}

beforeAll(async () => {
  const s = await setupProject('T4');
  ({ admin, qaqc, cht, gs } = s);
  P = s.projectId;
  codes = Object.fromEntries((await qaqc.get(`${base()}/approval-codes`)).body.items.map((c: { code: string; id: string }) => [c.code, c.id]));
  types = Object.fromEntries((await qaqc.get('/api/categories?type=DOCUMENT_TYPE')).body.items.map((c: { code: string; id: string }) => [c.code, c.id]));
  workItemCUA = (await qaqc.get('/api/categories?type=WORK_ITEM')).body.items.find((c: { code: string }) => c.code === 'CUA').id;
  // Vị trí: 3 cửa đi ở Block 1, tầng 1, phòng B1
  const file = await buildImportFile([{ block: '1', floor: '1', area: 'B1', workItem: 'Cửa nhôm kính', product: 'D1', quantity: 3 }]);
  const pv = await qaqc.upload(`${base()}/imports/preview`).attach('file', file, 'vt.xlsx');
  await qaqc.post(`${base()}/imports/commit`, { attachmentId: pv.body.attachmentId });
  positions = (await qaqc.get(`${base()}/positions`)).body.items;
  drawingVid = (await approvedDoc('SD-CUA-01', 'SD')).vid;
  severityMajor = (await qaqc.get('/api/categories?type=DEFECT_SEVERITY')).body.items.find((c: { code: string }) => c.code === 'MAJOR').id;
  gsUserId = (await admin.get('/api/users?pageSize=100')).body.items.find((u: { email: string }) => u.email === 'gs@eurowindow.local').id;
  specVid = (await approvedDoc('CDKT-01', 'SPEC')).vid;
});

describe('Quy tắc (hàm thuần)', () => {
  it('tiêu chí bắt buộc có nguồn + điều mục; dung sai phải đi với giá trị yêu cầu', () => {
    const codesOf = (x: Parameters<typeof validateTemplateItem>[0]) => validateTemplateItem(x, 0).map((m) => m.code);
    expect(codesOf({ name: 'Độ thẳng đứng', resultType: 'MEASURE' })).toEqual(expect.arrayContaining(['source:0', 'clause:0']));
    expect(codesOf({ name: 'x', resultType: 'MEASURE', tolerancePlus: 2, sourceVersionId: 'v', sourceClause: '3.1' })).toContain('required:0');
    expect(codesOf({ name: 'x', resultType: 'MEASURE', sourceVersionId: 'v', sourceClause: '3.1' })).toEqual([]);
  });
  it('không có dung sai thì không gợi ý; có dung sai chỉ gợi ý', () => {
    expect(suggestFromMeasurement({ resultType: 'MEASURE', requiredValue: null, toleranceMinus: null, tolerancePlus: null }, 5)).toBeNull();
    expect(suggestFromMeasurement({ resultType: 'MEASURE', requiredValue: 0, toleranceMinus: 2, tolerancePlus: 2 }, 1.5)).toBe(true);
    expect(suggestFromMeasurement({ resultType: 'MEASURE', requiredValue: 0, toleranceMinus: 2, tolerancePlus: 2 }, 3)).toBe(false);
  });
  it('kết luận Đạt: checklist đủ, tiêu chí bắt buộc đạt, đủ ảnh bắt buộc, bản vẽ còn hiệu lực', () => {
    const item = { id: 'i', name: 'Khung', resultType: 'BOTH' as const, mustPass: true, photoRequired: true, measuredValue: null, passed: null, note: null, photoCount: 0 };
    const codesOf = missingForRoundConclusion('PASS', [item], { confirmed: true, drawingValid: false }).map((m) => m.code);
    expect(codesOf).toEqual(expect.arrayContaining(['checklistIncomplete', 'photoMissing', 'drawingOutdated']));
    expect(missingForRoundConclusion('FAIL', [{ ...item, passed: false }], { confirmed: true, drawingValid: true }).map((m) => m.code)).toContain('failedNoNote');
  });
});

describe('Checklist mẫu', () => {
  it('nguồn tiêu chí phải là hồ sơ Đã ký duyệt; mẫu đã dùng thì sửa tạo phiên bản mới', async () => {
    const draft = await qaqc.post(`${base()}/documents`, { code: 'CDKT-NHAP', name: 'nháp', typeId: types.SPEC });
    const draftVid = (await qaqc.get(`${base()}/documents/${draft.body.id}`)).body.document.versions[0].id;
    const bad = await qaqc.post(`${base()}/checklist-templates`, { workItemId: workItemCUA, stage: 'INTERNAL', name: 'NT nội bộ cửa', items: [{ name: 'Độ thẳng đứng', resultType: 'MEASURE', unit: 'mm', sourceVersionId: draftVid, sourceClause: '5.2' }] });
    expect(bad.status).toBe(422);
    expect((await gs.post(`${base()}/checklist-templates`, { workItemId: workItemCUA, stage: 'INTERNAL', name: 'x', items: [] })).status).toBe(403);
    for (const stage of ['SITE_CHECK', 'INTERNAL']) {
      const ok = await qaqc.post(`${base()}/checklist-templates`, {
        workItemId: workItemCUA,
        stage,
        name: `Checklist ${stage}`,
        items: [
          { name: 'Đúng vị trí theo bản vẽ', resultType: 'PASS_FAIL', sourceVersionId: drawingVid, sourceClause: 'Bản vẽ KT-01', photoRequired: true },
          { name: 'Độ thẳng đứng khung', resultType: 'BOTH', unit: 'mm', sourceVersionId: specVid, sourceClause: 'Mục 5.2' },
        ],
      });
      expect(ok.status).toBe(201);
      expect(ok.body.items[1]).toMatchObject({ requiredValue: null, toleranceMinus: null, tolerancePlus: null }); // không tự đặt dung sai
    }
  });

  it('không tạo được phiếu khi chưa có checklist mẫu cho công đoạn', async () => {
    const r = await qaqc.post(`${base()}/installation-inspections`, { stage: 'FRAME', workItemId: workItemCUA, positionIds: [positions[0].id], drawingVersionId: drawingVid });
    expect(r.status).toBe(422);
    expect(r.body.missing.map((m: { code: string }) => m.code)).toContain('noTemplate');
  });
});

describe('[Điều kiện hoàn thành] một vị trí đi hết luồng từ Chưa có mặt bằng đến Hoàn thành', () => {
  it('đi hết luồng, kể cả vòng không đạt → khắc phục → kiểm tra lại và tư vấn yêu cầu khắc phục → trình lại', async () => {
    const pos = positions[0];
    expect(await position(pos.id)).toMatchObject({ siteStatus: 'NOT_READY', constructionStatus: 'NO_SITE', qualityStatus: 'NOT_INSPECTED', signStatus: 'NOT_CREATED' });

    // ── Công đoạn 1: mặt bằng → thi công → lắp xong
    expect((await setStatus(gs, pos.id, 'siteStatus', 'READY')).status).toBe(200);
    expect((await setStatus(gs, pos.id, 'siteStatus', 'QUALIFIED')).status).toBe(200);
    expect((await setStatus(gs, pos.id, 'constructionStatus', 'IN_PROGRESS')).status).toBe(200);
    // Chưa lắp xong thì chưa yêu cầu nghiệm thu nội bộ
    expect((await gs.post(`${base()}/positions/${pos.id}/quality`, { action: 'REQUEST_INTERNAL' })).status).toBe(422);
    expect((await setStatus(gs, pos.id, 'constructionStatus', 'INSTALLED')).status).toBe(200);
    expect((await gs.post(`${base()}/positions/${pos.id}/quality`, { action: 'REQUEST_INTERNAL' })).status).toBe(200);
    // Đã vào nghiệm thu: không đổi thi công được nữa
    expect((await setStatus(gs, pos.id, 'constructionStatus', 'IN_PROGRESS')).status).toBe(400);

    // ── Nghiệm thu nội bộ: phiếu cần bản vẽ đã duyệt
    expect((await qaqc.post(`${base()}/installation-inspections`, { stage: 'INTERNAL', workItemId: workItemCUA, positionIds: [pos.id] })).status).toBe(422);
    const insp = await qaqc.post(`${base()}/installation-inspections`, { stage: 'INTERNAL', workItemId: workItemCUA, positionIds: [pos.id], drawingVersionId: drawingVid });
    expect(insp.status).toBe(201);
    const I = insp.body.id as string;
    // Không cho vị trí vào hai phiếu đang mở cùng công đoạn
    expect((await qaqc.post(`${base()}/installation-inspections`, { stage: 'INTERNAL', workItemId: workItemCUA, positionIds: [pos.id], drawingVersionId: drawingVid })).status).toBe(422);

    // Lần 1: chưa điền checklist → không kết luận Đạt được
    let [r1] = await roundsOf(I, pos.id);
    let c = await qaqc.post(`${base()}/inspection-rounds/${r1.id}/conclude`, { result: 'PASS', confirm: true });
    expect(c.status).toBe(422);
    expect(c.body.missing.map((m: { code: string }) => m.code)).toEqual(expect.arrayContaining(['checklistIncomplete', 'photoMissing']));
    // GS điền checklist (một tiêu chí không đạt), GS không được kết luận
    await fillRound(r1, true);
    expect((await gs.post(`${base()}/inspection-rounds/${r1.id}/conclude`, { result: 'FAIL', confirm: true })).status).toBe(403);
    expect((await qaqc.post(`${base()}/inspection-rounds/${r1.id}/conclude`, { result: 'PASS', confirm: true })).body.missing.map((m: { code: string }) => m.code)).toContain('mustPassFailed');
    // Chưa ghi lỗi → không kết luận Không đạt được (giai đoạn 5)
    expect((await qaqc.post(`${base()}/inspection-rounds/${r1.id}/conclude`, { result: 'FAIL', confirm: true })).body.missing.map((m: { code: string }) => m.code)).toContain('noDefect');
    const defect1 = await recordDefect(gs, pos.id, r1.id);
    expect((await qaqc.post(`${base()}/inspection-rounds/${r1.id}/conclude`, { result: 'FAIL', confirm: true })).status).toBe(200);
    expect((await position(pos.id)).qualityStatus).toBe('FAILED_NEEDS_FIX');

    // Báo khắc phục vị trí: mọi lỗi của lần kiểm tra phải ở "Chờ kiểm tra lại"
    expect((await cht.post(`${base()}/inspection-rounds/${r1.id}/report-fix`, { fixNote: 'Căn chỉnh khung, bổ sung vít' })).status).toBe(422);
    await fixDefect(defect1);
    expect((await cht.post(`${base()}/inspection-rounds/${r1.id}/report-fix`, { fixNote: 'Căn chỉnh khung, bổ sung vít' })).status).toBe(200);
    expect((await position(pos.id)).qualityStatus).toBe('FIXED_AWAITING_RECHECK');

    // Kiểm tra lại: lần 2 là bản ghi mới, lần 1 giữ nguyên
    expect((await qaqc.post(`${base()}/inspection-rounds/${r1.id}/recheck`)).status).toBe(201);
    const rounds = await roundsOf(I, pos.id);
    expect(rounds.map((r: { roundNo: number; result: string }) => `${r.roundNo}:${r.result}`)).toEqual(['1:FAIL', '2:PENDING']);
    expect(rounds[0].items[0]).toMatchObject({ passed: false, note: 'Khung lệch, thiếu vít' });
    const r2 = rounds[1];
    expect(r2.prevRoundId).toBe(r1.id);
    await fillRound(r2);
    expect((await qaqc.post(`${base()}/inspection-rounds/${r2.id}/conclude`, { result: 'PASS', confirm: false })).status).toBe(422);
    // Lỗi của lần 1 chưa được QA/QC kiểm tra lại đạt → lần 2 chưa Đạt được
    expect((await qaqc.post(`${base()}/inspection-rounds/${r2.id}/conclude`, { result: 'PASS', confirm: true })).body.missing.map((m: { code: string }) => m.code)).toContain('prevDefectsOpen');
    expect((await defectAct(qaqc, defect1, { action: 'RECHECK', recheckResult: 'PASS' })).status).toBe(200);
    expect((await qaqc.post(`${base()}/inspection-rounds/${r2.id}/conclude`, { result: 'PASS', confirm: true })).status).toBe(200);
    expect((await position(pos.id)).qualityStatus).toBe('INTERNAL_PASSED');

    // Biên bản nội bộ → ký đủ nội bộ
    expect((await qaqc.post(`${base()}/installation-inspections/${I}/minutes`)).status).toBe(200);
    expect((await position(pos.id)).signStatus).toBe('CREATED_UNSIGNED');
    await sign(I, 'PREPARED');
    expect((await sign(I, 'CHECKED')).body.signStatus).toBe('SIGNED_ALL');
    expect((await position(pos.id)).signStatus).toBe('SIGNED_INTERNAL');

    // ── Nghiệm thu tư vấn
    const sup = await qaqc.post(`${base()}/installation-inspections`, { stage: 'SUPERVISOR', workItemId: workItemCUA, positionIds: [pos.id] });
    expect(sup.status).toBe(201);
    const S = sup.body.id as string;
    expect((await qaqc.post(`${base()}/installation-inspections/${S}/submit`, {})).status).toBe(422); // thiếu ngày trình
    expect((await qaqc.post(`${base()}/installation-inspections/${S}/submit`, { submittedAt: today })).status).toBe(200);
    expect((await position(pos.id)).qualityStatus).toBe('SUBMITTED_TO_SUPERVISOR');
    let [s1] = await roundsOf(S, pos.id);
    // Thiếu biên bản có chữ ký tư vấn và chưa ghi yêu cầu thành lỗi → bị chặn
    const blockedSup = await qaqc.upload(`${base()}/inspection-rounds/${s1.id}/supervisor-result`).field('payload', JSON.stringify({ result: 'FAIL', note: 'Chỉnh khe hở' }));
    expect(blockedSup.body.missing.map((m: { code: string }) => m.code)).toEqual(expect.arrayContaining(['supervisorDoc', 'noSupervisorDefect']));
    const supDefect = await recordDefect(qaqc, pos.id, s1.id, 'SUPERVISOR');
    const fail = await qaqc
      .upload(`${base()}/inspection-rounds/${s1.id}/supervisor-result`)
      .field('payload', JSON.stringify({ result: 'FAIL', note: 'Chỉnh khe hở gioăng' }))
      .attach('files', pdf, { filename: 'bb-tvgs.pdf', contentType: 'application/pdf' });
    expect(fail.status).toBe(200);
    expect((await position(pos.id)).qualityStatus).toBe('SUPERVISOR_REQUESTED_FIX');
    // Chưa kiểm tra lại đạt → không trình lại được
    expect((await qaqc.post(`${base()}/inspection-rounds/${s1.id}/resubmit`, { submittedAt: today })).status).toBe(422);
    await fixDefect(supDefect);
    expect((await gs.post(`${base()}/inspection-rounds/${s1.id}/report-fix`, { fixNote: 'Chỉnh khe hở gioăng' })).status).toBe(200);
    expect((await defectAct(qaqc, supDefect, { action: 'RECHECK', recheckResult: 'PASS' })).status).toBe(200);
    expect((await qaqc.post(`${base()}/inspection-rounds/${s1.id}/recheck`)).status).toBe(201);
    const check = (await roundsOf(S, pos.id))[1];
    expect(check).toMatchObject({ roundNo: 2, kind: 'CHECK' });
    expect((await qaqc.post(`${base()}/inspection-rounds/${check.id}/conclude`, { result: 'PASS', confirm: true, note: 'Đã kiểm tra lại yêu cầu của TVGS' })).status).toBe(200);
    expect((await qaqc.post(`${base()}/inspection-rounds/${check.id}/resubmit`, { submittedAt: today })).status).toBe(200);
    expect((await position(pos.id)).qualityStatus).toBe('SUBMITTED_TO_SUPERVISOR');
    const s3 = (await roundsOf(S, pos.id))[2];
    expect(s3).toMatchObject({ roundNo: 3, kind: 'SUPERVISOR', result: 'PENDING' });
    expect((await qaqc.upload(`${base()}/inspection-rounds/${s3.id}/supervisor-result`).field('payload', JSON.stringify({ result: 'PASS' }))).status).toBe(200);
    expect((await position(pos.id)).qualityStatus).toBe('SUPERVISOR_PASSED');

    // Biên bản tư vấn ký đủ → Đã ký đủ các bên → Hoàn thành
    expect((await qaqc.post(`${base()}/installation-inspections/${S}/minutes`)).status).toBe(200);
    await sign(S, 'PREPARED');
    expect((await position(pos.id)).signStatus).toBe('SIGNED_INTERNAL');
    await sign(S, 'SUPERVISOR');
    const done = await position(pos.id);
    expect(done).toMatchObject({ constructionStatus: 'INSTALLED', qualityStatus: 'SUPERVISOR_PASSED', signStatus: 'SIGNED_ALL' });
    const completed = await qaqc.get(`${base()}/positions?completed=true`);
    expect(completed.body.items.map((p: { id: string }) => p.id)).toContain(pos.id);

    // Lịch sử đầy đủ từng bước, không mất lần kiểm tra nào
    const hist = await qaqc.get(`${base()}/positions/${pos.id}`);
    const quality = hist.body.history.filter((h: { field: string }) => h.field === 'qualityStatus').map((h: { toStatus: string }) => h.toStatus).reverse();
    expect(quality).toEqual(['AWAITING_INTERNAL', 'FAILED_NEEDS_FIX', 'FIXED_AWAITING_RECHECK', 'INTERNAL_PASSED', 'SUBMITTED_TO_SUPERVISOR', 'SUPERVISOR_REQUESTED_FIX', 'SUBMITTED_TO_SUPERVISOR', 'SUPERVISOR_PASSED']);
    const rounds2 = await qaqc.get(`${base()}/positions/${pos.id}/rounds`);
    expect(rounds2.body.items).toHaveLength(5);
  });
});

describe('Các chặn khác', () => {
  it('bản vẽ tham chiếu bị thay thế → không kết luận Đạt được', async () => {
    const pos = positions[1];
    for (const [f, t] of [['siteStatus', 'QUALIFIED'], ['constructionStatus', 'IN_PROGRESS'], ['constructionStatus', 'INSTALLED']]) await setStatus(gs, pos.id, f, t);
    await qaqc.post(`${base()}/positions/${pos.id}/quality`, { action: 'REQUEST_INTERNAL' });
    const sd = await approvedDoc('SD-CUA-02', 'SD');
    const insp = await qaqc.post(`${base()}/installation-inspections`, { stage: 'INTERNAL', workItemId: workItemCUA, positionIds: [pos.id], drawingVersionId: sd.vid });
    const [r1] = await roundsOf(insp.body.id, pos.id);
    await fillRound(r1);
    await prisma.documentVersion.update({ where: { id: sd.vid }, data: { status: 'SUPERSEDED' } });
    const c = await qaqc.post(`${base()}/inspection-rounds/${r1.id}/conclude`, { result: 'PASS', confirm: true });
    expect(c.status).toBe(422);
    expect(c.body.missing.map((m: { code: string }) => m.code)).toContain('drawingOutdated');
    await prisma.documentVersion.update({ where: { id: sd.vid }, data: { status: 'APPROVED' } });
    expect((await qaqc.post(`${base()}/inspection-rounds/${r1.id}/conclude`, { result: 'PASS', confirm: true })).status).toBe(200);
    // Bấm kết luận lần nữa bị từ chối
    expect((await qaqc.post(`${base()}/inspection-rounds/${r1.id}/conclude`, { result: 'PASS', confirm: true })).status).toBe(409);
  });

  it('dự án yêu cầu thử nghiệm hiện trường → chưa đính biên bản thử nghiệm thì không trình tư vấn', async () => {
    await admin.put(`${base()}`, { fieldTestWorkItems: ['CUA'] });
    const pos = positions[1];
    const I = (await qaqc.get(`${base()}/installation-inspections?positionId=${pos.id}&stage=INTERNAL`)).body.items[0].id;
    await qaqc.post(`${base()}/installation-inspections/${I}/minutes`);
    await sign(I, 'PREPARED');
    await sign(I, 'CHECKED');
    const S = (await qaqc.post(`${base()}/installation-inspections`, { stage: 'SUPERVISOR', workItemId: workItemCUA, positionIds: [pos.id] })).body.id;
    const r = await qaqc.post(`${base()}/installation-inspections/${S}/submit`, { submittedAt: today });
    expect(r.status).toBe(422);
    expect(r.body.missing[0].code).toBe(`fieldTest:${pos.code}`);
    await qaqc.upload(`${base()}/attachments`).field('entityType', 'position').field('entityId', pos.id).field('kind', 'FIELD_TEST').attach('files', pdf, { filename: 'thu-nuoc.pdf', contentType: 'application/pdf' });
    expect((await qaqc.post(`${base()}/installation-inspections/${S}/submit`, { submittedAt: today })).status).toBe(200);
    await admin.put(`${base()}`, { fieldTestWorkItems: [] });
  });

  it('sửa checklist đã dùng → phiên bản mới; phiếu cũ giữ nguyên phiên bản', async () => {
    const list = await qaqc.get(`${base()}/checklist-templates?stage=INTERNAL`);
    const t = list.body.items[0];
    const r = await qaqc.put(`${base()}/checklist-templates/${t.id}`, { name: t.name, items: [...t.items.map((i: object) => ({ ...i })), { name: 'Vận hành đóng mở', resultType: 'PASS_FAIL', sourceVersionId: specVid, sourceClause: 'Mục 7.1' }] });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ newVersion: true, version: t.version + 1 });
    const old = await prisma.checklistTemplate.findUniqueOrThrow({ where: { id: t.id }, include: { items: true } });
    expect(old).toMatchObject({ active: false });
    expect(old.items).toHaveLength(t.items.length);
  });

  it('sửa nhầm chất lượng chỉ Admin, có lý do', async () => {
    const pos = positions[2];
    for (const [f, t] of [['siteStatus', 'QUALIFIED'], ['constructionStatus', 'IN_PROGRESS'], ['constructionStatus', 'INSTALLED']]) await setStatus(gs, pos.id, f, t);
    await qaqc.post(`${base()}/positions/${pos.id}/quality`, { action: 'REQUEST_INTERNAL' });
    expect((await qaqc.post(`${base()}/positions/${pos.id}/quality`, { action: 'CORRECT', reason: 'nhầm' })).status).toBe(403);
    expect((await admin.post(`${base()}/positions/${pos.id}/quality`, { action: 'CORRECT' })).status).toBe(422);
    const r = await admin.post(`${base()}/positions/${pos.id}/quality`, { action: 'CORRECT', reason: 'Yêu cầu nhầm vị trí' });
    expect(r.body.qualityStatus).toBe('NOT_INSPECTED');
  });

  it('thống kê tỷ lệ đạt ngay lần đầu', async () => {
    const s = (await qaqc.get(`${base()}/stats`)).body.installation;
    expect(s.firstPass).toMatchObject({ pass: 1, total: 2, rate: 50 });
  });
});
