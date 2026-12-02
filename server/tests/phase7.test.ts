import { beforeAll, describe, expect, it } from 'vitest';
import { api, setupProject } from './helpers.js';
import { prisma } from '../src/db.js';

/**
 * GIAI ĐOẠN 7 — KIỂM THỬ TOÀN LUỒNG MỘT BLOCK.
 *
 * Điều kiện hoàn thành (mục 14): "Bộ phận hồ sơ và giám sát hiện trường chạy thử một Block không cần hỗ trợ".
 * Admin chỉ tạo dự án và gán người; SAU ĐÓ mọi bước chỉ do hai vai trò QA/QC (trưởng bộ phận hồ sơ)
 * và Giám sát hiện trường thực hiện — cuối bài kiểm tra nhật ký thao tác để chứng minh không ai khác phải vào.
 *
 * Block 1, 3 tầng × 2 phòng × 2 cửa = 12 vị trí:
 *  - 9 vị trí đi tới Hoàn thành; trong đó 2 vị trí không đạt lần 1 (lỗi → khắc phục → kiểm tra lại đạt)
 *    và 1 vị trí bị tư vấn yêu cầu khắc phục rồi trình lại;
 *  - 1 vị trí đang thi công, 1 vị trí mặt bằng bị vướng, 1 vị trí đã lắp chờ nghiệm thu.
 * Cuối cùng Dashboard, ma trận, danh sách và file Excel phải cho cùng một con số.
 */

type Api = ReturnType<typeof api>;
let P: string;
let qaqc: Api, gs: Api;
let qaqcId: string, gsId: string;
let startedAt: Date;
const today = new Date().toISOString().slice(0, 10);
const base = () => `/api/projects/${P}`;

/** Gọi API và bắt buộc thành công — bước nào bị chặn thì test dừng ngay, ghi rõ bước và lý do. */
async function ok<T = Record<string, unknown>>(step: string, r: Promise<{ status: number; body: unknown }> | { status: number; body: unknown }): Promise<T> {
  const res = await r;
  if (res.status >= 400) throw new Error(`[${step}] ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as T;
}
const form = (u: Api, url: string, payload: object) => u.upload(url).field('payload', JSON.stringify(payload));
const cats = async (type: string) => (await qaqc.get(`/api/categories?type=${type}`)).body.items as { id: string; code: string; name: string }[];
const position = async (id: string) => (await qaqc.get(`${base()}/positions/${id}`)).body.position;

type Round = { id: string; positionId: string; roundNo: number; kind: string; result: string; items: { templateItemId: string }[] };
const roundsOf = async (inspId: string) => (await qaqc.get(`${base()}/installation-inspections/${inspId}`)).body.inspection.rounds as Round[];

beforeAll(async () => {
  const s = await setupProject('T7');
  P = s.projectId;
  ({ qaqc, gs } = s);
  const users = (await s.admin.get('/api/users?pageSize=100')).body.items as { id: string; email: string }[];
  qaqcId = users.find((u) => u.email === 'qaqc@eurowindow.local')!.id;
  gsId = users.find((u) => u.email === 'gs@eurowindow.local')!.id;
  // Cấu hình hạn khắc phục — việc của quản trị dự án, làm trước khi giao cho hai bộ phận
  await s.admin.put(base(), { defectDueDays: { CRITICAL: 2, MAJOR: 5, MINOR: 10 } });
  startedAt = new Date();
});

describe('[Điều kiện hoàn thành] QA/QC và giám sát chạy hết một Block không cần hỗ trợ', () => {
  it('từ nhập vị trí đến Hoàn thành, số liệu báo cáo khớp nhau', async () => {
    const [docTypes, workItems, units, sev, defTypes] = await Promise.all(['DOCUMENT_TYPE', 'WORK_ITEM', 'UNIT', 'DEFECT_SEVERITY', 'DEFECT_TYPE'].map(cats));
    const id = (xs: { id: string; code: string }[], code: string) => xs.find((x) => x.code === code)!.id;
    const CUA = id(workItems, 'CUA');
    const MAJOR = id(sev, 'MAJOR');
    const codes = Object.fromEntries(((await qaqc.get(`${base()}/approval-codes`)).body.items as { code: string; id: string }[]).map((c) => [c.code, c.id]));

    // ── 1. QA/QC nhập vị trí hàng loạt trên web: tầng 1-3 × phòng B1,B2 × 2 cửa
    const rows = [{ block: '1', floor: '1-3', area: 'B1,B2', workItem: 'Cửa nhôm kính', product: 'D1', quantity: 2, designSize: '900x2200' }];
    const pv = await ok<{ items: { code: string; status: string }[] }>('xem trước nhập vị trí', qaqc.post(`${base()}/imports/preview`, { rows }));
    expect(pv.items.filter((i) => i.status === 'VALID')).toHaveLength(12);
    await ok('xác nhận nhập vị trí', qaqc.post(`${base()}/imports/commit`, { rows, codes: pv.items.map((i) => i.code) }));
    const all = (await qaqc.get(`${base()}/positions?pageSize=100`)).body.items as { id: string; code: string }[];
    expect(all).toHaveLength(12);
    const [obstructed, building, waiting, ...flow] = all; // 3 vị trí dừng giữa chừng, 9 vị trí đi hết luồng

    // ── 2. QA/QC lập hồ sơ: bản vẽ thi công + chỉ dẫn kỹ thuật + hồ sơ vật liệu → ký → trình → duyệt A
    const approved = async (code: string, type: string) => {
      const d = await ok<{ id: string }>(`tạo hồ sơ ${code}`, qaqc.post(`${base()}/documents`, { code, name: code, typeId: id(docTypes, type) }));
      const vid = (await qaqc.get(`${base()}/documents/${d.id}`)).body.document.versions[0].id as string;
      const tr = (p: object) => ok(`${code} chuyển trạng thái`, form(qaqc, `${base()}/document-versions/${vid}/transition`, p));
      await tr({ action: 'SIGN', signerName: 'Lê Thị Hồ Sơ', signerRole: 'PREPARED', signedAt: today });
      await tr({ action: 'SUBMIT', submittedAt: today, submittedTo: 'TVGS', transmittalNo: 'TR-01' });
      await tr({ action: 'APPROVE', approvalCodeId: codes.A, approverName: 'KS. Tư vấn', approvedAt: today });
      return vid;
    };
    const drawing = await approved('SD-CUA-B1', 'SD');
    const spec = await approved('CDKT-CUA', 'SPEC');
    const matDoc = await approved('MAT-NHOM', 'MAT');

    // ── 3. QA/QC nghiệm thu vật liệu đầu vào → lô được phép sử dụng
    const supplierId = (await qaqc.get('/api/organizations?type=SUPPLIER')).body.items[0].id;
    const mi = await ok<{ id: string }>('tạo phiếu vật liệu', qaqc.post(`${base()}/material-inspections`, {
      supplierId,
      deliveryNoteNo: 'PGH-T7',
      lines: [{ materialName: 'Thanh nhôm hệ 55', materialCode: 'AL55', unitId: id(units, 'CAY'), deliveredQty: 40, lotNo: 'AL-T7-01' }],
    }));
    const [line] = (await qaqc.get(`${base()}/material-inspections/${mi.id}`)).body.inspection.lines as { id: string }[];
    await ok('kết quả dòng vật liệu', qaqc.post(`${base()}/material-lines/${line.id}/result`, { result: 'PASSED', passedQty: 40, failedQty: 0, confirm: true }));
    await ok('tham chiếu hồ sơ vật liệu', qaqc.post(`${base()}/material-inspections/${mi.id}/references`, { documentVersionId: matDoc }));
    await ok('kết luận phiếu vật liệu', qaqc.post(`${base()}/material-inspections/${mi.id}/conclude`, { status: 'PASSED', confirm: true }));
    await ok('lập biên bản vật liệu', qaqc.post(`${base()}/material-inspections/${mi.id}/minutes`));
    for (const role of ['PREPARED', 'SUPPLIER_REP', 'SUPERVISOR']) {
      await ok(`ký biên bản vật liệu ${role}`, form(qaqc, `${base()}/material-inspections/${mi.id}/signatures`, { signerName: role, signRole: role, signedAt: today }));
    }
    const lot = (await qaqc.get(`${base()}/material-lots?search=AL-T7`)).body.items[0];
    expect(lot.usability.status).toBe('USABLE');

    // ── 4. QA/QC (trưởng bộ phận) lập checklist mẫu cho nghiệm thu nội bộ cửa
    await ok('checklist mẫu', qaqc.post(`${base()}/checklist-templates`, {
      workItemId: CUA,
      stage: 'INTERNAL',
      name: 'Nghiệm thu nội bộ cửa',
      items: [
        { name: 'Đúng vị trí, kích thước theo bản vẽ', resultType: 'PASS_FAIL', sourceVersionId: drawing, sourceClause: 'Bản vẽ KT-01' },
        { name: 'Độ thẳng đứng khung', resultType: 'BOTH', unit: 'mm', sourceVersionId: spec, sourceClause: 'Mục 5.2' },
        { name: 'Keo, gioăng hoàn thiện', resultType: 'PASS_FAIL', sourceVersionId: spec, sourceClause: 'Mục 7.1' },
      ],
    }));

    // ── 5. Giám sát cập nhật hiện trường
    const setStatus = (p: { id: string; code: string }, field: string, to: string) => ok(`${p.code} ${field}=${to}`, gs.post(`${base()}/positions/${p.id}/status`, { field, to }));
    await setStatus(obstructed, 'siteStatus', 'OBSTRUCTED');
    for (const p of [building, waiting, ...flow]) {
      await setStatus(p, 'siteStatus', 'READY');
      await setStatus(p, 'siteStatus', 'QUALIFIED');
      await setStatus(p, 'constructionStatus', 'IN_PROGRESS');
    }
    for (const p of [waiting, ...flow]) {
      await setStatus(p, 'constructionStatus', 'INSTALLED');
      await ok(`${p.code} yêu cầu nghiệm thu nội bộ`, gs.post(`${base()}/positions/${p.id}/quality`, { action: 'REQUEST_INTERNAL' }));
    }

    // ── 6. Nghiệm thu nội bộ: QA/QC lập phiếu, giám sát điền checklist, 2 vị trí không đạt có lỗi
    const internal = await ok<{ id: string }>('lập phiếu nội bộ', qaqc.post(`${base()}/installation-inspections`, { stage: 'INTERNAL', workItemId: CUA, positionIds: flow.map((p) => p.id), drawingVersionId: drawing }));
    const failing = new Set([flow[0].id, flow[1].id]);
    const defects: string[] = [];
    for (const r of await roundsOf(internal.id)) {
      const fail = failing.has(r.positionId);
      const items = r.items.map((it, i) => ({ templateItemId: it.templateItemId, passed: !(fail && i === 1), measuredValue: i === 1 ? (fail ? 6 : 1.5) : null, note: fail && i === 1 ? 'Khung lệch 6 mm' : null }));
      await ok('giám sát điền checklist', gs.put(`${base()}/inspection-rounds/${r.id}/items`, { items }));
      if (fail) {
        const d = await ok<{ id: string }>('giám sát ghi lỗi', form(gs, `${base()}/defects`, { positionId: r.positionId, roundId: r.id, templateItemId: r.items[1].templateItemId, severityId: MAJOR, typeId: id(defTypes, 'FRAME_PLUMB'), description: 'Khung không thẳng đứng', measuredValue: 6 }));
        defects.push(d.id);
      }
      await ok('QA/QC kết luận', qaqc.post(`${base()}/inspection-rounds/${r.id}/conclude`, { result: fail ? 'FAIL' : 'PASS', confirm: true, note: fail ? 'Có tiêu chí không đạt' : undefined }));
    }
    expect((await position(flow[0].id)).qualityStatus).toBe('FAILED_NEEDS_FIX');

    // ── 7. Khắc phục: QA/QC giao việc, giám sát khắc phục và báo, QA/QC kiểm tra lại rồi đóng lỗi
    const act = (u: Api, d: string, p: object) => ok(`lỗi ${JSON.stringify(p)}`, form(u, `${base()}/defects/${d}/transition`, p));
    for (const d of defects) {
      await ok('giao lỗi', qaqc.put(`${base()}/defects/${d}`, { responsibleText: 'Đội thi công 1', assigneeId: gsId }));
      await act(qaqc, d, { action: 'REPORT' });
      await act(gs, d, { action: 'START' });
      await act(gs, d, { action: 'SUBMIT_FIX', fixMeasure: 'Căn chỉnh khung, bổ sung vít' });
    }
    for (const r of (await roundsOf(internal.id)).filter((x) => x.result === 'FAIL')) {
      await ok('giám sát báo đã khắc phục', gs.post(`${base()}/inspection-rounds/${r.id}/report-fix`, { fixNote: 'Đã căn chỉnh lại khung' }));
      await ok('QA/QC mở lần kiểm tra lại', qaqc.post(`${base()}/inspection-rounds/${r.id}/recheck`));
    }
    for (const d of defects) {
      await act(qaqc, d, { action: 'RECHECK', recheckResult: 'PASS', note: 'Kiểm tra lại đạt' });
      await act(qaqc, d, { action: 'CLOSE' });
    }
    for (const r of (await roundsOf(internal.id)).filter((x) => x.roundNo === 2)) {
      await ok('điền checklist lần 2', gs.put(`${base()}/inspection-rounds/${r.id}/items`, { items: r.items.map((it) => ({ templateItemId: it.templateItemId, passed: true, measuredValue: 1 })) }));
      await ok('kết luận lần 2', qaqc.post(`${base()}/inspection-rounds/${r.id}/conclude`, { result: 'PASS', confirm: true }));
    }
    for (const p of flow) expect((await position(p.id)).qualityStatus).toBe('INTERNAL_PASSED');

    // Biên bản nội bộ ký đủ
    await ok('lập biên bản nội bộ', qaqc.post(`${base()}/installation-inspections/${internal.id}/minutes`));
    for (const role of ['PREPARED', 'CHECKED']) await ok(`ký nội bộ ${role}`, form(qaqc, `${base()}/installation-inspections/${internal.id}/signatures`, { signerName: role, signRole: role, signedAt: today }));
    expect((await position(flow[0].id)).signStatus).toBe('SIGNED_INTERNAL');

    // ── 8. Nghiệm thu tư vấn: trình; tư vấn yêu cầu sửa 1 vị trí → lỗi → khắc phục → trình lại → đạt
    const sup = await ok<{ id: string }>('lập phiếu tư vấn', qaqc.post(`${base()}/installation-inspections`, { stage: 'SUPERVISOR', workItemId: CUA, positionIds: flow.map((p) => p.id) }));
    await ok('trình tư vấn', qaqc.post(`${base()}/installation-inspections/${sup.id}/submit`, { submittedAt: today }));
    const supResult = (r: Round, result: 'PASS' | 'FAIL', note?: string) => ok(`kết quả tư vấn ${result}`, form(qaqc, `${base()}/inspection-rounds/${r.id}/supervisor-result`, { result, note }));
    const asked = flow[2].id;
    for (const r of await roundsOf(sup.id)) {
      if (r.positionId !== asked) {
        await supResult(r, 'PASS');
        continue;
      }
      const d = await ok<{ id: string }>('ghi yêu cầu tư vấn thành lỗi', form(qaqc, `${base()}/defects`, { positionId: r.positionId, roundId: r.id, source: 'SUPERVISOR', severityId: id(sev, 'MINOR'), description: 'TVGS: khe hở gioăng không đều' }));
      await supResult(r, 'FAIL', 'Chỉnh khe hở gioăng');
      await ok('giao lỗi tư vấn', qaqc.put(`${base()}/defects/${d.id}`, { responsibleText: 'Đội thi công 1', assigneeId: gsId }));
      await act(qaqc, d.id, { action: 'REPORT' });
      await act(gs, d.id, { action: 'START' });
      await act(gs, d.id, { action: 'SUBMIT_FIX', fixMeasure: 'Chỉnh lại gioăng' });
      await ok('báo khắc phục yêu cầu tư vấn', gs.post(`${base()}/inspection-rounds/${r.id}/report-fix`, { fixNote: 'Đã chỉnh gioăng' }));
      await act(qaqc, d.id, { action: 'RECHECK', recheckResult: 'PASS' });
      await act(qaqc, d.id, { action: 'CLOSE' });
      await ok('kiểm tra lại trước khi trình lại', qaqc.post(`${base()}/inspection-rounds/${r.id}/recheck`));
      const check = (await roundsOf(sup.id)).find((x) => x.positionId === asked && x.kind === 'CHECK')!;
      await ok('kết luận kiểm tra lại', qaqc.post(`${base()}/inspection-rounds/${check.id}/conclude`, { result: 'PASS', confirm: true, note: 'Đã xử lý yêu cầu TVGS' }));
      await ok('trình lại tư vấn', qaqc.post(`${base()}/inspection-rounds/${check.id}/resubmit`, { submittedAt: today }));
      const again = (await roundsOf(sup.id)).find((x) => x.positionId === asked && x.kind === 'SUPERVISOR' && x.result === 'PENDING')!;
      await supResult(again, 'PASS');
    }
    await ok('lập biên bản tư vấn', qaqc.post(`${base()}/installation-inspections/${sup.id}/minutes`));
    for (const role of ['PREPARED', 'SUPERVISOR']) await ok(`ký tư vấn ${role}`, form(qaqc, `${base()}/installation-inspections/${sup.id}/signatures`, { signerName: role, signRole: role, signedAt: today }));
    for (const p of flow) expect(await position(p.id)).toMatchObject({ constructionStatus: 'INSTALLED', qualityStatus: 'SUPERVISOR_PASSED', signStatus: 'SIGNED_ALL' });

    // ── 9. Số liệu: Dashboard = danh sách = ma trận = Excel
    const stats = (await qaqc.get(`${base()}/stats`)).body;
    expect(stats.progress).toMatchObject({ COMPLETED: 9, INSTALLED: 1, PREPARING: 1, BLOCKED: 1, FIXING: 0, ACCEPTING: 0, NOT_READY: 0 });
    expect(stats.defects).toMatchObject({ total: 3, open: 0, overdue: 0 });
    for (const [k, n] of Object.entries(stats.progress as Record<string, number>)) {
      expect((await qaqc.get(`${base()}/positions?progress=${k}`)).body.total, `nhóm ${k}`).toBe(n);
    }
    // Ma trận Block × tầng: cộng các ô theo nhóm phải bằng số trên Dashboard
    const matrix = (await qaqc.get(`${base()}/reports/matrix`)).body as { blocks: { floors: { progress: Record<string, number>; total: number }[] }[] };
    const sumMatrix: Record<string, number> = {};
    for (const fl of matrix.blocks.flatMap((b) => b.floors)) for (const [k, n] of Object.entries(fl.progress)) sumMatrix[k] = (sumMatrix[k] ?? 0) + n;
    expect(sumMatrix).toEqual(Object.fromEntries(Object.entries(stats.progress as Record<string, number>).filter(([, n]) => n > 0)));
    const xls = await qaqc.get(`${base()}/exports/positions.xlsx?progress=COMPLETED`);
    expect(xls.status).toBe(200);
    expect(String(xls.headers['content-type'])).toContain('spreadsheetml');

    // Lịch sử của một vị trí khó nhất đủ các bước, không mất lần kiểm tra nào
    const hist = (await qaqc.get(`${base()}/positions/${flow[0].id}`)).body.history as { field: string; toStatus: string }[];
    expect(hist.filter((h) => h.field === 'qualityStatus').map((h) => h.toStatus).reverse()).toEqual([
      'AWAITING_INTERNAL',
      'FAILED_NEEDS_FIX',
      'FIXED_AWAITING_RECHECK',
      'INTERNAL_PASSED',
      'SUBMITTED_TO_SUPERVISOR',
      'SUPERVISOR_PASSED',
    ]);

    // ── 10. Không cần hỗ trợ: mọi thao tác ghi sau khi giao dự án chỉ do QA/QC và giám sát thực hiện
    const actors = await prisma.activityLog.groupBy({ by: ['userId'], where: { projectId: P, createdAt: { gte: startedAt }, action: { not: 'LOGIN' } }, _count: true });
    expect(new Set(actors.map((a) => a.userId))).toEqual(new Set([qaqcId, gsId]));
    const byGs = actors.find((a) => a.userId === gsId)!._count;
    expect(byGs).toBeGreaterThan(30); // giám sát thực sự làm phần hiện trường, không phải QA/QC làm thay
  });
});

describe('Xử lý lỗi rõ ràng', () => {
  it('thao tác sai trả thông báo tiếng Việt, kèm danh sách điều kiện còn thiếu và đường dẫn', async () => {
    const p = (await qaqc.get(`${base()}/positions?pageSize=1&progress=INSTALLED`)).body.items[0];
    const CUA = (await cats('WORK_ITEM')).find((c) => c.code === 'CUA')!.id;
    // Không có bản vẽ đã duyệt → 422 với từng điều kiện thiếu
    const r = await qaqc.post(`${base()}/installation-inspections`, { stage: 'INTERNAL', workItemId: CUA, positionIds: [p.id] });
    expect(r.status).toBe(422);
    expect(r.body.error).toMatch(/[à-ỹ]/);
    expect(r.body.missing.length).toBeGreaterThan(0);
    expect(r.body.missing[0]).toHaveProperty('message');
    // Dữ liệu không hợp lệ → 400 chỉ rõ trường
    const bad = await qaqc.post(`${base()}/imports/preview`, { rows: 'x' });
    expect(bad.status).toBe(400);
    // Không có quyền → 403; không tồn tại → 404; chưa đăng nhập → 401
    expect((await gs.post(`${base()}/checklist-templates`, { workItemId: CUA, stage: 'FRAME', name: 'x', items: [] })).status).toBe(403);
    expect((await qaqc.get(`${base()}/positions/00000000-0000-0000-0000-000000000000`)).status).toBe(404);
    expect((await api('khong-hop-le').get(`${base()}/positions`)).status).toBe(401);
  });
});
