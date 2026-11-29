import { beforeAll, describe, expect, it } from 'vitest';
import { api, setupProject } from './helpers.js';
import { lotUsability, missingForConclusion, missingForLineResult, signStatusFrom, suggestConclusion } from '../src/lib/materialWorkflow.js';
import { prisma } from '../src/db.js';

type Api = ReturnType<typeof api>;
let P: string;
let admin: Api, qaqc: Api, cht: Api, gdda: Api, gs: Api;
let codes: Record<string, string>;
let types: Record<string, string>;
let supplierId: string;
let unitId: string;
const pdf = Buffer.from('%PDF-1.4\n%%EOF');
const today = new Date().toISOString().slice(0, 10);
const base = () => `/api/projects/${P}`;

/** Tạo một hồ sơ và đưa tới trạng thái mong muốn qua đúng quy trình. */
async function makeDoc(code: string, typeCode: string, until: 'UNSIGNED' | 'SUBMITTED' | 'APPROVED') {
  const r = await qaqc.post(`${base()}/documents`, { code, name: code, typeId: types[typeCode] });
  const d = await qaqc.get(`${base()}/documents/${r.body.id}`);
  const vid = d.body.document.versions[0].id as string;
  const tr = (payload: object, file = false) => {
    const x = qaqc.upload(`${base()}/document-versions/${vid}/transition`).field('payload', JSON.stringify(payload));
    return file ? x.attach('files', pdf, { filename: 'a.pdf', contentType: 'application/pdf' }) : x;
  };
  if (until !== 'UNSIGNED') {
    await tr({ action: 'SIGN', signerName: 'A', signerRole: 'PREPARED', signedAt: today });
    await tr({ action: 'SUBMIT', submittedAt: today, submittedTo: 'TVGS' });
  }
  if (until === 'APPROVED') await tr({ action: 'APPROVE', approvalCodeId: codes.A, approverName: 'TV', approvedAt: today }, true);
  return { id: r.body.id as string, vid };
}

async function makeInspection(lines: { materialName: string; deliveredQty: number; lotNo?: string }[]) {
  const r = await qaqc.post(`${base()}/material-inspections`, { supplierId, deliveryNoteNo: 'PGH-01', lines: lines.map((l) => ({ ...l, unitId })) });
  expect(r.status).toBe(201);
  const d = await qaqc.get(`${base()}/material-inspections/${r.body.id}`);
  return { id: r.body.id as string, code: r.body.code as string, lines: d.body.inspection.lines as { id: string }[] };
}
const result = (u: Api, lineId: string, body: object) => u.post(`${base()}/material-lines/${lineId}/result`, { confirm: true, ...body });
const conclude = (u: Api, id: string, status: string, extra: object = {}) => u.post(`${base()}/material-inspections/${id}/conclude`, { status, confirm: true, ...extra });
const sign = (id: string, signRole: string) =>
  qaqc.upload(`${base()}/material-inspections/${id}/signatures`).field('payload', JSON.stringify({ signerName: `Người ký ${signRole}`, signRole, signedAt: today }));
const detail = (id: string) => qaqc.get(`${base()}/material-inspections/${id}`);

beforeAll(async () => {
  const s = await setupProject('T3');
  ({ admin, qaqc, cht, gdda, gs } = s);
  P = s.projectId;
  codes = Object.fromEntries((await qaqc.get(`${base()}/approval-codes`)).body.items.map((c: { code: string; id: string }) => [c.code, c.id]));
  types = Object.fromEntries((await qaqc.get('/api/categories?type=DOCUMENT_TYPE')).body.items.map((c: { code: string; id: string }) => [c.code, c.id]));
  unitId = (await qaqc.get('/api/categories?type=UNIT')).body.items[0].id;
  supplierId = (await qaqc.get('/api/organizations?type=SUPPLIER')).body.items[0].id;
});

describe('Quy tắc nghiệp vụ (hàm thuần)', () => {
  it('kết quả dòng cần người kiểm tra xác nhận và số lượng hợp lệ', () => {
    expect(missingForLineResult('PASSED', { deliveredQty: 10, passedQty: 10, failedQty: 0, confirmed: false }).map((m) => m.code)).toContain('confirm');
    expect(missingForLineResult('PASSED', { deliveredQty: 10, passedQty: 8, failedQty: 2, confirmed: true }).map((m) => m.code)).toEqual(expect.arrayContaining(['passedHasFailed', 'passedQty']));
    expect(missingForLineResult('FAILED', { deliveredQty: 10, passedQty: 8, failedQty: 3, confirmed: true }).map((m) => m.code)).toContain('qtyExceeded');
    expect(missingForLineResult('FAILED', { deliveredQty: 10, passedQty: 7, failedQty: 3, confirmed: true })).toEqual([]);
  });
  it('chỉ gợi ý kết luận, không tự kết luận', () => {
    expect(suggestConclusion([{ result: 'PASSED', passedQty: 1 }, { result: 'NOT_INSPECTED', passedQty: 0 }])).toBeNull();
    expect(suggestConclusion([{ result: 'PASSED', passedQty: 1 }, { result: 'FAILED', passedQty: 2 }])).toBe('PARTIAL');
    expect(suggestConclusion([{ result: 'FAILED', passedQty: 0 }])).toBe('FAILED');
  });
  it('kết luận Không đạt / Đạt một phần bắt buộc đủ hướng xử lý', () => {
    const lines = [{ id: 'l1', materialName: 'Kính', deliveredQty: 10, passedQty: 7, failedQty: 3, result: 'FAILED' as const, dispositionQty: 1 }];
    expect(missingForConclusion('PARTIAL', lines).map((m) => m.code)).toContain('disposition:l1');
    expect(missingForConclusion('PARTIAL', [{ ...lines[0], dispositionQty: 3 }])).toEqual([]);
    expect(missingForConclusion('PASSED', [{ ...lines[0], dispositionQty: 3 }]).map((m) => m.code)).toContain('notAllPassed');
  });
  it('dòng chờ bổ sung hồ sơ / chờ xử lý chặn kết luận cuối (phát hiện khi chạy thử)', () => {
    const lines = [
      { id: 'l1', materialName: 'Nhôm', deliveredQty: 10, passedQty: 10, failedQty: 0, result: 'PASSED' as const, dispositionQty: 0 },
      { id: 'l2', materialName: 'Kính', deliveredQty: 10, passedQty: 7, failedQty: 3, result: 'FAILED' as const, dispositionQty: 3 },
      { id: 'l3', materialName: 'Keo', deliveredQty: 5, passedQty: 0, failedQty: 0, result: 'AWAITING_DOCS' as const, dispositionQty: 0 },
    ];
    for (const s of ['PASSED', 'FAILED', 'PARTIAL'] as const) expect(missingForConclusion(s, lines).map((m) => m.code)).toContain('linesUndecided');
    expect(missingForConclusion('AWAITING_DOCS', lines)).toEqual([]);
  });
  it('trạng thái ký từ vai trò bắt buộc', () => {
    expect(signStatusFrom(false, [], ['A'])).toBe('NOT_CREATED');
    expect(signStatusFrom(true, [], ['A', 'B'])).toBe('CREATED_UNSIGNED');
    expect(signStatusFrom(true, ['A'], ['A', 'B'])).toBe('PARTIALLY_SIGNED');
    expect(signStatusFrom(true, ['B', 'A', 'C'], ['A', 'B'])).toBe('SIGNED_ALL');
  });
  it('lô chỉ dùng khi kiểm tra Đạt + biên bản ký đủ (+ tư vấn nếu dự án yêu cầu)', () => {
    const line = { result: 'PASSED' as const, passedQty: 5, dispositions: [] };
    const insp = { inspectionStatus: 'PASSED' as const, signStatus: 'PARTIALLY_SIGNED' as const, approvalStatus: 'NOT_SUBMITTED' as const, voidedAt: null };
    expect(lotUsability(line, insp, { lotRequiresSupervisor: false }).status).toBe('NOT_YET');
    expect(lotUsability(line, { ...insp, signStatus: 'SIGNED_ALL' }, { lotRequiresSupervisor: false }).status).toBe('USABLE');
    expect(lotUsability(line, { ...insp, signStatus: 'SIGNED_ALL' }, { lotRequiresSupervisor: true }).status).toBe('NOT_YET');
  });
});

describe('Phiếu nghiệm thu vật liệu qua API', () => {
  it('[điều kiện hoàn thành] không chọn được hồ sơ chưa duyệt, đã thay thế, hay sai loại', async () => {
    const { id } = await makeInspection([{ materialName: 'Thanh nhôm', deliveredQty: 100 }]);
    const unsigned = await makeDoc('MAT-UNS', 'MAT', 'UNSIGNED');
    const submitted = await makeDoc('MAT-SUB', 'MAT', 'SUBMITTED');
    const wrongType = await makeDoc('MS-01', 'MS', 'APPROVED');
    for (const v of [unsigned.vid, submitted.vid, wrongType.vid]) {
      const r = await qaqc.post(`${base()}/material-inspections/${id}/references`, { documentVersionId: v });
      expect(r.status).toBe(422);
    }
    const ok = await makeDoc('MAT-OK', 'MAT', 'APPROVED');
    const r = await qaqc.post(`${base()}/material-inspections/${id}/references`, { documentVersionId: ok.vid });
    expect(r.status).toBe(201);
    expect(r.body.info).toMatchObject({ documentCode: 'MAT-OK', revision: '00', approvalCode: 'A' });
    // Danh sách để chọn chỉ có revision đã ký duyệt đúng loại
    const pick = await qaqc.get(`${base()}/approved-versions?typeCodes=MAT,CAT,SD,MSUB,SAMPLE`);
    const picked = pick.body.items.map((v: { id: string }) => v.id);
    expect(picked).toContain(ok.vid);
    expect(picked).not.toContain(unsigned.vid);
    expect(picked).not.toContain(wrongType.vid);
  });

  it('luồng đầy đủ: ghi kết quả → kết luận → hướng xử lý đúng vai trò → biên bản → ký đủ → lô được dùng', async () => {
    const insp = await makeInspection([
      { materialName: 'Thanh nhôm hệ 55', deliveredQty: 100, lotNo: 'AL-2611-01' },
      { materialName: 'Kính cường lực 10mm', deliveredQty: 20, lotNo: 'GL-2611-07' },
    ]);
    const [al, gl] = insp.lines;
    const doc = await makeDoc('MAT-FLOW', 'MAT', 'APPROVED');
    await qaqc.post(`${base()}/material-inspections/${insp.id}/references`, { documentVersionId: doc.vid });

    // GS không được kết luận
    expect((await result(gs, al.id, { result: 'PASSED', passedQty: 100, failedQty: 0 })).status).toBe(403);
    // Không xác nhận → bị chặn
    expect((await result(qaqc, al.id, { result: 'PASSED', passedQty: 100, failedQty: 0, confirm: false })).status).toBe(422);
    expect((await result(qaqc, al.id, { result: 'PASSED', passedQty: 100, failedQty: 0 })).status).toBe(200);
    expect((await result(qaqc, gl.id, { result: 'FAILED', passedQty: 17, failedQty: 3, resultNote: 'Mẻ cạnh' })).status).toBe(200);

    // Hệ thống không tự kết luận: chỉ gợi ý
    let d = await detail(insp.id);
    expect(d.body.inspection.inspectionStatus).toBe('INSPECTING');
    expect(d.body.suggestedConclusion).toBe('PARTIAL');

    // Chưa có hướng xử lý cho phần không đạt → không kết luận được
    const blockedConclusion = await conclude(qaqc, insp.id, 'PARTIAL');
    expect(blockedConclusion.status).toBe(422);
    expect(blockedConclusion.body.missing.some((m: { code: string }) => m.code.startsWith('disposition:'))).toBe(true);

    // Đề xuất: trả 2 tấm, cách ly 1 tấm. GS không đề xuất được.
    expect((await gs.post(`${base()}/material-lines/${gl.id}/dispositions`, { type: 'RETURN', quantity: 2, returnDate: today, returnDocNo: 'PT-01' })).status).toBe(403);
    expect((await qaqc.post(`${base()}/material-lines/${gl.id}/dispositions`, { type: 'RETURN', quantity: 2 })).status).toBe(422); // thiếu ngày trả, chứng từ
    const ret = await qaqc.post(`${base()}/material-lines/${gl.id}/dispositions`, { type: 'RETURN', quantity: 2, returnDate: today, returnDocNo: 'PT-01' });
    const quar = await qaqc.post(`${base()}/material-lines/${gl.id}/dispositions`, { type: 'QUARANTINE', quantity: 1, quarantineLocation: 'Kho tầng hầm', reason: 'Mẻ cạnh', deadline: today });
    expect((await qaqc.post(`${base()}/material-lines/${gl.id}/dispositions`, { type: 'QUARANTINE', quantity: 1, quarantineLocation: 'x', reason: 'x', deadline: today })).status).toBe(422); // vượt phần không đạt

    // [điều kiện hoàn thành] xác nhận đúng vai trò
    expect((await qaqc.post(`${base()}/dispositions/${ret.body.id}/confirm`)).status).toBe(403); // QA/QC không xác nhận trả hàng
    expect((await gs.post(`${base()}/dispositions/${quar.body.id}/confirm`)).status).toBe(403);
    expect((await cht.post(`${base()}/dispositions/${ret.body.id}/confirm`)).status).toBe(200); // CHT xác nhận trả hàng
    expect((await cht.post(`${base()}/dispositions/${quar.body.id}/confirm`)).status).toBe(403); // CHT không xác nhận cách ly
    const qConfirmed = await qaqc.post(`${base()}/dispositions/${quar.body.id}/confirm`);
    expect(qConfirmed.status).toBe(200);
    expect(qConfirmed.body).toMatchObject({ status: 'CONFIRMED', confirmedRole: 'DOCUMENT_CONTROL' });

    expect((await conclude(qaqc, insp.id, 'PASSED')).status).toBe(422); // không phải mọi dòng Đạt
    expect((await conclude(qaqc, insp.id, 'PARTIAL', { confirm: false })).status).toBe(422);
    expect((await conclude(qaqc, insp.id, 'PARTIAL')).status).toBe(200);

    // Lập biên bản → khoá nội dung
    expect((await qaqc.post(`${base()}/material-inspections/${insp.id}/minutes`)).status).toBe(200);
    expect((await result(qaqc, al.id, { result: 'PASSED', passedQty: 100, failedQty: 0 })).status).toBe(422);
    expect((await qaqc.put(`${base()}/material-lines/${al.id}`, { deliveredQty: 90 })).status).toBe(422);

    // Ký: chưa đủ vai trò → lô chưa dùng được
    await sign(insp.id, 'PREPARED');
    d = await detail(insp.id);
    expect(d.body.inspection.signStatus).toBe('PARTIALLY_SIGNED');
    expect(d.body.missingRoles).toEqual(['SUPPLIER_REP', 'SUPERVISOR']);
    expect(d.body.inspection.lines.find((l: { id: string }) => l.id === al.id).usability.status).toBe('NOT_YET');
    await sign(insp.id, 'SUPPLIER_REP');
    const last = await sign(insp.id, 'SUPERVISOR');
    expect(last.body.signStatus).toBe('SIGNED_ALL');
    d = await detail(insp.id);
    const lines = Object.fromEntries(d.body.inspection.lines.map((l: { id: string; usability: unknown }) => [l.id, l.usability]));
    expect(lines[al.id]).toMatchObject({ status: 'USABLE', usableQty: 100 });
    expect(lines[gl.id]).toMatchObject({ status: 'USABLE', usableQty: 17, quarantinedQty: 1 });
    // Phiếu đã ký đủ: tham chiếu đóng lại, giữ nguyên revision
    const refs = await prisma.documentReference.findMany({ where: { entityId: insp.id } });
    expect(refs.every((r) => !r.isOpen && r.documentVersionId === doc.vid)).toBe(true);
    // Hồ sơ hiện danh sách phiếu đang tham chiếu
    const docDetail = await qaqc.get(`${base()}/documents/${doc.id}`);
    expect(docDetail.body.references[0].entityLabel).toContain(insp.code);

    // Tra cứu lô
    const lots = await qaqc.get(`${base()}/material-lots?search=GL-2611`);
    expect(lots.body.items[0]).toMatchObject({ lotNo: 'GL-2611-07', usability: { status: 'USABLE' } });
    // Lịch sử đủ các bước
    expect(d.body.history.length).toBeGreaterThanOrEqual(8);
  });

  it('chấp nhận có điều kiện: chỉ Giám đốc dự án, bắt buộc văn bản chấp thuận của tư vấn', async () => {
    const insp = await makeInspection([{ materialName: 'Keo silicone', deliveredQty: 50 }]);
    await result(qaqc, insp.lines[0].id, { result: 'FAILED', passedQty: 0, failedQty: 50, resultNote: 'Sai màu' });
    const c = await qaqc.post(`${base()}/material-lines/${insp.lines[0].id}/dispositions`, { type: 'CONDITIONAL', quantity: 50, conditions: 'Chỉ dùng tại vị trí khuất', usageScope: 'Tầng kỹ thuật' });
    expect(c.status).toBe(201);
    expect((await cht.post(`${base()}/dispositions/${c.body.id}/confirm`)).status).toBe(403);
    expect((await qaqc.post(`${base()}/dispositions/${c.body.id}/confirm`)).status).toBe(403);
    expect((await gdda.post(`${base()}/dispositions/${c.body.id}/confirm`)).status).toBe(422); // thiếu văn bản
    const ok = await gdda.upload(`${base()}/dispositions/${c.body.id}/confirm`).attach('files', pdf, { filename: 'chap-thuan-tvgs.pdf', contentType: 'application/pdf' });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ status: 'CONFIRMED', confirmedRole: 'PROJECT_DIRECTOR' });
    expect(ok.body.attachmentId).toBeTruthy();
    // Xác nhận lại lần nữa (bấm trùng) bị từ chối
    expect((await gdda.upload(`${base()}/dispositions/${c.body.id}/confirm`).attach('files', pdf, { filename: 'b.pdf', contentType: 'application/pdf' })).status).toBe(409);
  });

  it('không lập biên bản khi chưa kết luận, chưa đối chiếu hồ sơ, hoặc hồ sơ đối chiếu đã bị thay thế', async () => {
    const insp = await makeInspection([{ materialName: 'Gioăng EPDM', deliveredQty: 200 }]);
    let r = await qaqc.post(`${base()}/material-inspections/${insp.id}/minutes`);
    expect(r.body.missing.map((m: { code: string }) => m.code)).toEqual(expect.arrayContaining(['notConcluded', 'noReference']));
    await result(qaqc, insp.lines[0].id, { result: 'PASSED', passedQty: 200, failedQty: 0 });
    await conclude(qaqc, insp.id, 'PASSED');
    const doc = await makeDoc('CAT-GASKET', 'CAT', 'APPROVED');
    await qaqc.post(`${base()}/material-inspections/${insp.id}/references`, { documentVersionId: doc.vid });
    // Revision mới của catalogue được duyệt → bản đang tham chiếu thành Đã thay thế
    const dd = await qaqc.get(`${base()}/documents/${doc.id}`);
    expect(dd.body.canCreateRevision).not.toBeNull(); // mã A không lập revision mới; dùng sửa trực tiếp DB để mô phỏng thay thế
    await prisma.documentVersion.update({ where: { id: doc.vid }, data: { status: 'SUPERSEDED' } });
    r = await qaqc.post(`${base()}/material-inspections/${insp.id}/minutes`);
    expect(r.status).toBe(422);
    expect(r.body.missing[0].code).toBe(`refOutdated:${doc.vid}`);
    await prisma.documentVersion.update({ where: { id: doc.vid }, data: { status: 'APPROVED' } });
    expect((await qaqc.post(`${base()}/material-inspections/${insp.id}/minutes`)).status).toBe(200);
  });

  it('trình tư vấn và ghi nhận kết quả (bắt buộc văn bản); dự án yêu cầu tư vấn thì lô chờ tư vấn', async () => {
    await admin.put(`${base()}`, { lotRequiresSupervisor: true, requiredSignRoles: { material_inspection: ['PREPARED'] } });
    const insp = await makeInspection([{ materialName: 'Phụ kiện bản lề', deliveredQty: 40, lotNo: 'HW-01' }]);
    await result(qaqc, insp.lines[0].id, { result: 'PASSED', passedQty: 40, failedQty: 0 });
    await conclude(qaqc, insp.id, 'PASSED');
    const doc = await makeDoc('MAT-HW', 'MAT', 'APPROVED');
    await qaqc.post(`${base()}/material-inspections/${insp.id}/references`, { documentVersionId: doc.vid });
    expect((await qaqc.post(`${base()}/material-inspections/${insp.id}/submit`)).status).toBe(422); // chưa lập biên bản
    await qaqc.post(`${base()}/material-inspections/${insp.id}/minutes`);
    expect((await sign(insp.id, 'PREPARED')).body.signStatus).toBe('SIGNED_ALL');
    let d = await detail(insp.id);
    expect(d.body.inspection.lines[0].usability.status).toBe('NOT_YET');
    expect((await qaqc.post(`${base()}/material-inspections/${insp.id}/submit`)).status).toBe(200);
    const noFile = await qaqc.upload(`${base()}/material-inspections/${insp.id}/supervisor-result`).field('payload', JSON.stringify({ result: 'ACCEPTED', resultBy: 'KS TVGS' }));
    expect(noFile.status).toBe(422);
    const ok = await qaqc
      .upload(`${base()}/material-inspections/${insp.id}/supervisor-result`)
      .field('payload', JSON.stringify({ result: 'ACCEPTED', resultBy: 'KS TVGS' }))
      .attach('files', pdf, { filename: 'bb-tvgs.pdf', contentType: 'application/pdf' });
    expect(ok.status).toBe(200);
    d = await detail(insp.id);
    expect(d.body.inspection.approvalStatus).toBe('ACCEPTED');
    expect(d.body.inspection.lines[0].usability.status).toBe('USABLE');
    await admin.put(`${base()}`, { lotRequiresSupervisor: false, requiredSignRoles: null });
  });

  it('xoá phiếu chưa ký; phiếu đã có chữ ký chỉ được huỷ có lý do, đúng vai trò', async () => {
    const a = await makeInspection([{ materialName: 'Vít inox', deliveredQty: 1000 }]);
    expect((await gs.del(`${base()}/material-inspections/${a.id}`)).status).toBe(403);
    expect((await qaqc.del(`${base()}/material-inspections/${a.id}`)).status).toBe(200);

    const b = await makeInspection([{ materialName: 'Vít inox', deliveredQty: 1000 }]);
    await result(qaqc, b.lines[0].id, { result: 'PASSED', passedQty: 1000, failedQty: 0 });
    await conclude(qaqc, b.id, 'PASSED');
    await qaqc.post(`${base()}/material-inspections/${b.id}/references`, { documentVersionId: (await makeDoc('MAT-VIT', 'MAT', 'APPROVED')).vid });
    await qaqc.post(`${base()}/material-inspections/${b.id}/minutes`);
    await sign(b.id, 'PREPARED');
    expect((await qaqc.del(`${base()}/material-inspections/${b.id}`)).status).toBe(409);
    expect((await qaqc.post(`${base()}/material-inspections/${b.id}/void`, { reason: 'Lập nhầm' })).status).toBe(403);
    expect((await cht.post(`${base()}/material-inspections/${b.id}/void`, { reason: 'Lập nhầm phiếu' })).status).toBe(200);
    expect(await prisma.materialInspection.count({ where: { id: b.id } })).toBe(1);
  });

  it('thống kê Dashboard khớp danh sách lọc', async () => {
    const stats = (await qaqc.get(`${base()}/stats`)).body.materials;
    const list = async (qs: string) => (await qaqc.get(`${base()}/material-inspections?${qs}`)).body.total;
    expect(stats.total).toBe(await list(''));
    expect(stats.byStatus.PARTIAL ?? 0).toBe(await list('inspectionStatus=PARTIAL'));
    expect(stats.waiting).toBe(await list('inspectionStatus=NOT_INSPECTED,INSPECTING'));
    expect(stats.quarantinedLots).toBeGreaterThanOrEqual(1);
    expect(stats.byDisposition.RETURN).toBe(2);
  });
});
