import { beforeAll, describe, expect, it } from 'vitest';
import type { DocumentStatus } from '@prisma/client';
import { api, setupProject } from './helpers.js';
import { canCreateRevision, missingForAction, nextRevisionLabel, overdueKind, targetStatus, type DocumentAction } from '../src/lib/documentWorkflow.js';
import { assertReferenceableVersion } from '../src/lib/documents.js';
import { prisma } from '../src/db.js';

type Api = ReturnType<typeof api>;
let P: string;
let admin: Api, qaqc: Api, cht: Api, gdda: Api, gs: Api;
let codes: Record<string, string>;
let typeSD: string;
let typeMAT: string;

const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
const today = new Date().toISOString().slice(0, 10);

function transition(user: Api, vid: string, payload: Record<string, unknown>, withFile = false) {
  const r = user.upload(`/api/projects/${P}/document-versions/${vid}/transition`).field('payload', JSON.stringify(payload));
  return withFile ? r.attach('files', pdf, { filename: 'phan-hoi.pdf', contentType: 'application/pdf' }) : r;
}
const sign = (u: Api, vid: string) => transition(u, vid, { action: 'SIGN', signerName: 'Nguyễn Văn A', signerRole: 'PREPARED', signedAt: today });
const submit = (u: Api, vid: string) => transition(u, vid, { action: 'SUBMIT', submittedAt: today, submittedTo: 'TVGS', transmittalNo: 'TR-001' });
const approve = (u: Api, vid: string, code: 'A' | 'B', extra: Record<string, unknown> = {}) =>
  transition(u, vid, { action: 'APPROVE', approvalCodeId: codes[code], approverName: 'KS. TVGS', approvedAt: today, approvalComments: code === 'B' ? 'Bổ sung chi tiết gioăng' : undefined, ...extra }, true);

async function createDoc(code: string, typeId = typeSD) {
  const r = await qaqc.post(`/api/projects/${P}/documents`, { code, name: `Hồ sơ ${code}`, typeId, firstRevision: { revision: '00' } });
  expect(r.status).toBe(201);
  const d = await qaqc.get(`/api/projects/${P}/documents/${r.body.id}`);
  return { id: r.body.id as string, vid: d.body.document.versions[0].id as string };
}
const detail = (id: string) => qaqc.get(`/api/projects/${P}/documents/${id}`);

beforeAll(async () => {
  const s = await setupProject('T2');
  ({ admin, qaqc, cht, gdda, gs } = s);
  P = s.projectId;
  const c = await qaqc.get(`/api/projects/${P}/approval-codes`);
  codes = Object.fromEntries(c.body.items.map((x: { code: string; id: string }) => [x.code, x.id]));
  const types = await qaqc.get('/api/categories?type=DOCUMENT_TYPE');
  typeSD = types.body.items.find((t: { code: string }) => t.code === 'SD').id;
  typeMAT = types.body.items.find((t: { code: string }) => t.code === 'MAT').id;
});

describe('Bảng chuyển trạng thái (hàm thuần)', () => {
  const ALL: DocumentStatus[] = ['UNSIGNED', 'SIGNED', 'SUBMITTED', 'APPROVED', 'REJECTED', 'SUPERSEDED', 'VOIDED'];
  const ACTIONS: DocumentAction[] = ['SIGN', 'SUBMIT', 'APPROVE', 'REJECT', 'VOID', 'CORRECT'];
  const ALLOWED = new Set([
    'UNSIGNED:SIGN', 'SIGNED:SUBMIT', 'SUBMITTED:APPROVE', 'SUBMITTED:REJECT',
    'UNSIGNED:VOID', 'SIGNED:VOID', 'SUBMITTED:VOID', 'APPROVED:VOID', 'REJECTED:VOID',
    'SIGNED:CORRECT', 'SUBMITTED:CORRECT', 'APPROVED:CORRECT', 'REJECTED:CORRECT',
  ]);
  it('chỉ các cặp trong bảng 4.3 là hợp lệ', () => {
    for (const s of ALL) for (const a of ACTIONS) expect(targetStatus(a, s) !== null, `${s}:${a}`).toBe(ALLOWED.has(`${s}:${a}`));
  });
  it('không thao tác nào đưa hồ sơ vào Đã thay thế', () => {
    for (const s of ALL) for (const a of ACTIONS) expect(targetStatus(a, s)).not.toBe('SUPERSEDED');
  });
  it('ký duyệt bắt buộc file, người duyệt, ngày, mã; mã B bắt buộc ý kiến', () => {
    const m = missingForAction('APPROVE', { fileCount: 0, approvalGroup: 'APPROVED_WITH_COMMENTS' }).map((x) => x.code);
    expect(m).toEqual(expect.arrayContaining(['approverName', 'approvedAt', 'approvedFile', 'approvalComments']));
    expect(missingForAction('APPROVE', { fileCount: 1, approvalGroup: 'REJECTED', approverName: 'x', approvedAt: new Date() }).map((x) => x.code)).toContain('approvalCodeGroup');
  });
  it('bị trả về: cần file ý kiến hoặc nội dung yêu cầu', () => {
    expect(missingForAction('REJECT', { fileCount: 0, rejectedAt: new Date(), rejectedByName: 'x' }).map((x) => x.code)).toContain('rejectionNote');
    expect(missingForAction('REJECT', { fileCount: 0, rejectedAt: new Date(), rejectedByName: 'x', rejectionNote: 'Sửa chi tiết' })).toEqual([]);
  });
  it('revision mới: chỉ sau Bị trả về hoặc Đã ký duyệt mã B', () => {
    expect(canCreateRevision({ status: 'REJECTED', approvalGroup: 'REJECTED' })).toBeNull();
    expect(canCreateRevision({ status: 'APPROVED', approvalGroup: 'APPROVED_WITH_COMMENTS' })).toBeNull();
    expect(canCreateRevision({ status: 'APPROVED', approvalGroup: 'APPROVED' })).not.toBeNull();
    expect(canCreateRevision({ status: 'SUBMITTED', approvalGroup: null })).not.toBeNull();
    expect(nextRevisionLabel('00')).toBe('01');
    expect(nextRevisionLabel('A')).toBe('B');
    expect(nextRevisionLabel('R09')).toBe('R10');
  });
  it('cảnh báo chờ ký / chờ duyệt theo ngưỡng dự án', () => {
    const old = new Date(Date.now() - 10 * 86_400_000);
    expect(overdueKind({ status: 'UNSIGNED', statusAt: old }, { signWaitDays: 5, approvalWaitDays: null })).toBe('SIGN');
    expect(overdueKind({ status: 'SUBMITTED', statusAt: old }, { signWaitDays: null, approvalWaitDays: 7 })).toBe('APPROVAL');
    expect(overdueKind({ status: 'SUBMITTED', statusAt: old }, { signWaitDays: null, approvalWaitDays: null })).toBeNull();
  });
});

describe('Luồng hồ sơ qua API', () => {
  it('đi hết luồng Chưa ký → Đã ký → Trình duyệt → Đã ký duyệt (A), có lịch sử và chữ ký', async () => {
    const { id, vid } = await createDoc('SD-A-01');
    expect((await sign(qaqc, vid)).status).toBe(200);
    expect((await submit(qaqc, vid)).status).toBe(200);
    const ok = await approve(qaqc, vid, 'A');
    expect(ok.status).toBe(200);
    const d = await detail(id);
    expect(d.body.document.latestStatus).toBe('APPROVED');
    expect(d.body.document.currentVersionId).toBe(vid);
    expect(d.body.signatures).toHaveLength(1);
    const h = await qaqc.get(`/api/projects/${P}/document-versions/${vid}/history`);
    expect(h.body.items.map((x: { toStatus: string }) => x.toStatus)).toEqual(['APPROVED', 'SUBMITTED', 'SIGNED', 'UNSIGNED']);
    expect(h.body.items[0].role).toBe('DOCUMENT_CONTROL');
    const files = await qaqc.get(`/api/projects/${P}/attachments?entityType=document_version&entityId=${vid}`);
    expect(files.body.items[0].kind).toBe('APPROVED');
  });

  it('backend từ chối mọi chuyển đổi ngoài bảng', async () => {
    const { vid } = await createDoc('SD-X-01');
    // Chưa ký: không trình, không duyệt, không trả về, không sửa nhầm
    for (const action of ['SUBMIT', 'APPROVE', 'REJECT'] as const) {
      const r = await transition(qaqc, vid, { action, submittedAt: today, submittedTo: 'TVGS', approvalCodeId: codes.A, approverName: 'x', approvedAt: today, rejectedAt: today, rejectedByName: 'x', rejectionNote: 'x' }, true);
      expect(r.status, action).toBe(422);
      expect(r.body.missing[0].code).toBe('invalidTransition');
    }
    expect((await transition(admin, vid, { action: 'CORRECT', reason: 'thử sửa nhầm' })).status).toBe(422);
    await sign(qaqc, vid);
    // Đã ký: không duyệt thẳng
    expect((await approve(qaqc, vid, 'A')).status).toBe(422);
    expect((await sign(qaqc, vid)).status).toBe(422);
    await submit(qaqc, vid);
    expect((await submit(qaqc, vid)).status).toBe(422);
    // Không gửi thao tác lạ
    expect((await transition(qaqc, vid, { action: 'SUPERSEDE' })).status).toBe(400);
  });

  it('không ký duyệt khi thiếu file, thiếu ý kiến với mã B, hoặc dùng mã C', async () => {
    const { vid } = await createDoc('SD-X-02');
    await sign(qaqc, vid);
    await submit(qaqc, vid);
    const noFile = await transition(qaqc, vid, { action: 'APPROVE', approvalCodeId: codes.A, approverName: 'x', approvedAt: today });
    expect(noFile.status).toBe(422);
    expect(noFile.body.missing.map((m: { code: string }) => m.code)).toContain('approvedFile');
    const noComment = await approve(qaqc, vid, 'B', { approvalComments: '' });
    expect(noComment.body.missing.map((m: { code: string }) => m.code)).toContain('approvalComments');
    const codeC = await approve(qaqc, vid, 'A', { approvalCodeId: codes.C });
    expect(codeC.body.missing.map((m: { code: string }) => m.code)).toContain('approvalCodeGroup');
  });

  it('phân quyền: GS không tạo hồ sơ, CHT ký được nhưng không trình, GĐDA không ghi mã duyệt', async () => {
    expect((await gs.post(`/api/projects/${P}/documents`, { code: 'X', name: 'x', typeId: typeSD })).status).toBe(403);
    const { vid } = await createDoc('SD-X-03');
    expect((await sign(gs, vid)).status).toBe(403);
    expect((await sign(cht, vid)).status).toBe(200);
    expect((await submit(cht, vid)).status).toBe(403);
    await submit(qaqc, vid);
    expect((await approve(gdda, vid, 'A')).status).toBe(403);
    expect((await transition(qaqc, vid, { action: 'CORRECT', reason: 'nhầm ngày' })).status).toBe(403);
  });

  it('mã C → Bị trả về → revision mới; revision bị trả về giữ nguyên', async () => {
    const { id, vid } = await createDoc('SD-C-01');
    await sign(qaqc, vid);
    await submit(qaqc, vid);
    expect((await qaqc.post(`/api/projects/${P}/documents/${id}/revisions`)).status).toBe(422);
    const rej = await transition(qaqc, vid, { action: 'REJECT', approvalCodeId: codes.C, rejectedAt: today, rejectedByName: 'TVGS', rejectionNote: 'Sai chi tiết liên kết' });
    expect(rej.status).toBe(200);
    const rev = await qaqc.post(`/api/projects/${P}/documents/${id}/revisions`);
    expect(rev.status).toBe(201);
    expect(rev.body.revision).toBe('01');
    const d = await detail(id);
    expect(d.body.document.versions.map((v: { revision: string; status: string }) => `${v.revision}:${v.status}`)).toEqual(['01:UNSIGNED', '00:REJECTED']);
    expect(d.body.document.currentVersionId).toBeNull();
  });

  it('revision mới được duyệt → bản cũ tự chuyển Đã thay thế; tối đa một revision hiệu lực', async () => {
    const { id, vid } = await createDoc('SD-B-01');
    await sign(qaqc, vid);
    await submit(qaqc, vid);
    await approve(qaqc, vid, 'B');
    // Mã B: bản B vẫn dùng được trong khi lập revision mới
    const rev = await qaqc.post(`/api/projects/${P}/documents/${id}/revisions`);
    expect(rev.status).toBe(201);
    const v1 = rev.body.id;
    let d = await detail(id);
    expect(d.body.document.currentVersionId).toBe(vid);
    await expect(assertReferenceableVersion(P, vid)).resolves.toMatchObject({ approvalGroup: 'APPROVED_WITH_COMMENTS', approvalComments: 'Bổ sung chi tiết gioăng' });

    await sign(qaqc, v1);
    await submit(qaqc, v1);
    const ok = await approve(qaqc, v1, 'A');
    expect(ok.status).toBe(200);
    expect(ok.body.superseded).toEqual([vid]);
    d = await detail(id);
    const byRev = Object.fromEntries(d.body.document.versions.map((v: { revision: string; status: string }) => [v.revision, v.status]));
    expect(byRev).toEqual({ '01': 'APPROVED', '00': 'SUPERSEDED' });
    expect(d.body.document.currentVersionId).toBe(v1);
    expect(await prisma.documentVersion.count({ where: { documentId: id, status: 'APPROVED' } })).toBe(1);
    const oldHist = await qaqc.get(`/api/projects/${P}/document-versions/${vid}/history`);
    expect(oldHist.body.items[0]).toMatchObject({ fromStatus: 'APPROVED', toStatus: 'SUPERSEDED', userName: 'Hệ thống' });
    // Bản đã thay thế không được tham chiếu, không bị huỷ / sửa nhầm
    await expect(assertReferenceableVersion(P, vid)).rejects.toMatchObject({ status: 422 });
    expect((await transition(admin, vid, { action: 'VOID', reason: 'thử huỷ bản cũ' })).status).toBe(422);
    // Người phụ trách nhận thông báo
    const n = await qaqc.get('/api/notifications');
    expect(n.body.items.some((x: { type: string; entityId: string }) => x.type === 'SUPERSEDED' && x.entityId === id)).toBe(true);

    // Admin sửa nhầm Rev.01 → khôi phục Rev.00
    expect((await transition(admin, v1, { action: 'CORRECT', reason: 'ghi nhầm mã duyệt' })).status).toBe(200);
    d = await detail(id);
    const after = Object.fromEntries(d.body.document.versions.map((v: { revision: string; status: string }) => [v.revision, v.status]));
    expect(after).toEqual({ '01': 'SUBMITTED', '00': 'APPROVED' });
    expect(d.body.document.currentVersionId).toBe(vid);
  });

  it('chỉ tham chiếu được hồ sơ Đã ký duyệt và đúng loại', async () => {
    const { vid } = await createDoc('MAT-01', typeMAT);
    await expect(assertReferenceableVersion(P, vid)).rejects.toMatchObject({ status: 422 });
    await sign(qaqc, vid);
    await submit(qaqc, vid);
    await approve(qaqc, vid, 'A');
    await expect(assertReferenceableVersion(P, vid, ['MAT', 'CAT'])).resolves.toMatchObject({ revision: '00' });
    await expect(assertReferenceableVersion(P, vid, ['SD', 'MS'])).rejects.toMatchObject({ status: 422 });
    const list = await qaqc.get(`/api/projects/${P}/approved-versions?typeCodes=MAT`);
    expect(list.body.items.map((v: { id: string }) => v.id)).toEqual([vid]);
  });

  it('huỷ cần lý do và đúng vai trò; hồ sơ đã ký không xoá được, chưa ký thì xoá được', async () => {
    const a = await createDoc('SD-V-01');
    await sign(qaqc, a.vid);
    expect((await qaqc.del(`/api/projects/${P}/documents/${a.id}`)).status).toBe(409);
    expect((await transition(qaqc, a.vid, { action: 'VOID', reason: 'không dùng' })).status).toBe(403);
    expect((await transition(cht, a.vid, { action: 'VOID' })).status).toBe(422);
    const v = await transition(cht, a.vid, { action: 'VOID', reason: 'Hồ sơ không còn dùng' });
    expect(v.status).toBe(200);
    expect(v.body.version).toMatchObject({ status: 'VOIDED', statusBeforeVoid: 'SIGNED', voidReason: 'Hồ sơ không còn dùng' });
    expect(await prisma.documentVersion.count({ where: { id: a.vid } })).toBe(1);

    const b = await createDoc('SD-V-02');
    expect((await gs.del(`/api/projects/${P}/documents/${b.id}`)).status).toBe(403);
    expect((await qaqc.del(`/api/projects/${P}/documents/${b.id}`)).status).toBe(200);
  });

  it('lọc theo trạng thái, mã duyệt, quá hạn; thống kê Dashboard khớp danh sách', async () => {
    await admin.put(`/api/projects/${P}`, { signWaitDays: 3, approvalWaitDays: 5 });
    const { id } = await createDoc('SD-OLD-01');
    await prisma.document.update({ where: { id }, data: { latestStatusAt: new Date(Date.now() - 10 * 86_400_000) } });
    const overdue = await qaqc.get(`/api/projects/${P}/documents?overdue=true`);
    expect(overdue.body.items.map((d: { code: string }) => d.code)).toEqual(['SD-OLD-01']);
    expect(overdue.body.items[0].overdue).toBe('SIGN');
    const stats = await qaqc.get(`/api/projects/${P}/stats`);
    const approvedB = await qaqc.get(`/api/projects/${P}/documents?approvalGroup=APPROVED_WITH_COMMENTS`);
    const approvedA = await qaqc.get(`/api/projects/${P}/documents?approvalGroup=APPROVED`);
    const unsigned = await qaqc.get(`/api/projects/${P}/documents?status=UNSIGNED`);
    const all = await qaqc.get(`/api/projects/${P}/documents`);
    expect(stats.body.documents.overdue).toBe(overdue.body.total);
    expect(stats.body.documents.approvedB).toBe(approvedB.body.total);
    expect(stats.body.documents.approvedA).toBe(approvedA.body.total);
    expect(stats.body.documents.byStatus.UNSIGNED).toBe(unsigned.body.total);
    expect(stats.body.documents.total).toBe(all.body.total);
  });

  it('mã duyệt đã dùng không được đổi nhóm', async () => {
    const r = await admin.put(`/api/projects/${P}/approval-codes/${codes.A}`, { group: 'REJECTED' });
    expect(r.status).toBe(409);
  });
});
