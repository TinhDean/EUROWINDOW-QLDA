/**
 * Checklist mẫu cho dự án mẫu A (hạng mục Cửa nhôm kính) — để thử phân hệ nghiệm thu lắp đặt.
 *
 * Tuân thủ nguyên tắc 1.2.2: KHÔNG có dung sai / giá trị yêu cầu nào. Tên tiêu chí lấy từ
 * "Gợi ý danh mục tiêu chí theo công đoạn" (mục 6.3). Nguồn tiêu chí là các hồ sơ MẪU (bản vẽ,
 * chỉ dẫn kỹ thuật, biện pháp) ở trạng thái Đã ký duyệt — phải thay bằng hồ sơ & điều khoản thật của dự án.
 *
 * Chạy lại nhiều lần không tạo trùng. Chạy riêng: npx tsx prisma/sample-checklists.ts
 */
import type { ChecklistResultType, InstallationStage, PrismaClient } from '@prisma/client';

const CLAUSE = 'Mục mẫu — thay bằng điều khoản thực tế của dự án';

const SAMPLE_DOCS = [
  { code: 'SD-MAU-CUA', name: 'Bản vẽ thi công cửa nhôm kính (mẫu)', type: 'SD' },
  { code: 'CDKT-MAU', name: 'Chỉ dẫn kỹ thuật phần nhôm kính (mẫu)', type: 'SPEC' },
  { code: 'BPTC-MAU', name: 'Biện pháp thi công lắp đặt cửa (mẫu)', type: 'MS' },
];

type ItemDef = { name: string; resultType?: ChecklistResultType; unit?: string; photo?: boolean; mustPass?: boolean; src?: 'SD-MAU-CUA' | 'CDKT-MAU' | 'BPTC-MAU' };
const TEMPLATES: { stage: InstallationStage; name: string; items: ItemDef[] }[] = [
  {
    stage: 'SITE_CHECK',
    name: 'Kiểm tra mặt bằng trước thi công cửa',
    items: [
      { name: 'Đã có mặt bằng bàn giao', src: 'BPTC-MAU' },
      { name: 'Kích thước ô chờ', resultType: 'BOTH', unit: 'mm', src: 'SD-MAU-CUA' },
      { name: 'Cao độ', resultType: 'BOTH', unit: 'mm', src: 'SD-MAU-CUA' },
      { name: 'Vị trí không bị vướng / cấn', photo: true, src: 'BPTC-MAU' },
      { name: 'Đủ điều kiện thi công', src: 'BPTC-MAU' },
    ],
  },
  {
    stage: 'FRAME',
    name: 'Kiểm tra lắp đặt khung cửa',
    items: [
      { name: 'Đúng vị trí theo bản vẽ', src: 'SD-MAU-CUA' },
      { name: 'Đúng kích thước', resultType: 'BOTH', unit: 'mm', src: 'SD-MAU-CUA' },
      { name: 'Độ thẳng đứng khung', resultType: 'BOTH', unit: 'mm', photo: true, src: 'CDKT-MAU' },
      { name: 'Độ cân bằng', resultType: 'BOTH', unit: 'mm', src: 'CDKT-MAU' },
      { name: 'Liên kết và cố định khung', photo: true, src: 'BPTC-MAU' },
      { name: 'Khe hở kỹ thuật', resultType: 'BOTH', unit: 'mm', src: 'CDKT-MAU' },
    ],
  },
  {
    stage: 'FINISH',
    name: 'Kiểm tra hoàn thiện cửa',
    items: [
      { name: 'Chèn vữa', src: 'BPTC-MAU' },
      { name: 'Bơm keo Silicone', photo: true, src: 'CDKT-MAU' },
      { name: 'Vít liên kết', src: 'SD-MAU-CUA' },
      { name: 'Bề mặt hoàn thiện', photo: true, src: 'CDKT-MAU' },
      { name: 'Vệ sinh sản phẩm', mustPass: false, src: 'BPTC-MAU' },
    ],
  },
  {
    stage: 'INTERNAL',
    name: 'Nghiệm thu nội bộ cửa nhôm kính',
    items: [
      { name: 'Kiểm tra thực tế đúng bản vẽ', src: 'SD-MAU-CUA' },
      { name: 'Độ thẳng đứng khung', resultType: 'BOTH', unit: 'mm', src: 'CDKT-MAU' },
      { name: 'Vận hành đóng mở', src: 'CDKT-MAU' },
      { name: 'Keo, gioăng, vít hoàn thiện', src: 'CDKT-MAU' },
      { name: 'Ảnh minh chứng tổng thể', photo: true, src: 'BPTC-MAU' },
    ],
  },
];

export async function applySampleChecklists(prisma: PrismaClient) {
  const project = await prisma.project.findUnique({ where: { code: 'A' } });
  if (!project || project.voidedAt) return 0;
  const admin = await prisma.user.findUnique({ where: { email: 'admin@eurowindow.local' } });
  const codeA = await prisma.approvalCode.findFirst({ where: { projectId: project.id, group: 'APPROVED' }, orderBy: { sortOrder: 'asc' } });
  const workItem = await prisma.category.findUnique({ where: { type_code: { type: 'WORK_ITEM', code: 'CUA' } } });
  if (!admin || !codeA || !workItem) return 0;

  // Hồ sơ mẫu ở trạng thái Đã ký duyệt (A) — có lịch sử ghi rõ "Dữ liệu mẫu"
  const versionByCode: Record<string, string> = {};
  for (const d of SAMPLE_DOCS) {
    const type = await prisma.category.findUniqueOrThrow({ where: { type_code: { type: 'DOCUMENT_TYPE', code: d.type } } });
    let doc = await prisma.document.findUnique({ where: { projectId_code: { projectId: project.id, code: d.code } } });
    if (!doc) {
      const now = new Date();
      doc = await prisma.document.create({ data: { projectId: project.id, code: d.code, name: d.name, typeId: type.id, workItemId: workItem.id, ownerId: admin.id, note: 'Hồ sơ mẫu để thử nghiệm thu lắp đặt', createdById: admin.id } });
      const v = await prisma.documentVersion.create({
        data: {
          projectId: project.id, documentId: doc.id, revision: '00', revisionIndex: 0, status: 'APPROVED', statusAt: now,
          signedAt: now, signerName: 'Dữ liệu mẫu', signerRole: 'PREPARED', submittedAt: now, submittedTo: 'TVGS (mẫu)', submittedByName: 'Dữ liệu mẫu', submittedVersion: '00',
          approvalCodeId: codeA.id, approvalGroup: 'APPROVED', approvedAt: now, approverName: 'TVGS (mẫu)', createdById: admin.id,
        },
      });
      await prisma.approvalHistory.create({ data: { projectId: project.id, entityType: 'document_version', entityId: v.id, field: 'status', fromStatus: null, toStatus: 'APPROVED', userName: 'Hệ thống', role: 'SYSTEM', note: 'Dữ liệu mẫu — hồ sơ đã duyệt để thử nghiệm thu lắp đặt' } });
      await prisma.document.update({ where: { id: doc.id }, data: { latestVersionId: v.id, latestRevision: '00', latestStatus: 'APPROVED', latestStatusAt: now, latestGroup: 'APPROVED', currentVersionId: v.id, currentRevision: '00', currentGroup: 'APPROVED' } });
    }
    const current = await prisma.documentVersion.findFirst({ where: { documentId: doc.id, status: 'APPROVED' }, orderBy: { revisionIndex: 'desc' } });
    if (current) versionByCode[d.code] = current.id;
  }

  let created = 0;
  for (const t of TEMPLATES) {
    const exists = await prisma.checklistTemplate.findFirst({ where: { projectId: project.id, workItemId: workItem.id, stage: t.stage } });
    if (exists) continue;
    const tpl = await prisma.checklistTemplate.create({
      data: {
        projectId: project.id, workItemId: workItem.id, stage: t.stage, version: 1, name: t.name, note: 'Checklist mẫu — chưa có dung sai; nhập giá trị yêu cầu / dung sai từ tài liệu dự án', createdById: admin.id,
        items: {
          create: t.items.map((it, i) => ({
            sortOrder: i + 1, name: it.name, resultType: it.resultType ?? 'PASS_FAIL', unit: it.unit, sourceVersionId: versionByCode[it.src ?? 'CDKT-MAU'], sourceClause: CLAUSE,
            photoRequired: it.photo ?? false, mustPass: it.mustPass ?? true,
          })),
        },
      },
      include: { items: true },
    });
    await prisma.documentReference.createMany({
      data: tpl.items.map((it) => ({ projectId: project.id, entityType: 'checklist_item', entityId: it.id, entityLabel: `Checklist ${tpl.name} v1: ${it.name}`, documentVersionId: it.sourceVersionId, isOpen: true, createdById: admin.id })),
    });
    created++;
  }
  return created;
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('prisma/sample-checklists.ts')) {
  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient();
  console.log(`Đã tạo ${await applySampleChecklists(prisma)} checklist mẫu`);
  await prisma.$disconnect();
}
