/**
 * Chạy một lần khi lên giai đoạn 4: bỏ trạng thái CHẤT LƯỢNG / BIÊN BẢN giả lập của dữ liệu mẫu
 * (do sample-progress.ts bản cũ sinh ra, không có phiếu nghiệm thu thật đi kèm).
 *
 *  - Chỉ xoá các dòng lịch sử qualityStatus/signStatus có ghi chú "dữ liệu mẫu".
 *  - Vị trí nào không còn lịch sử chất lượng/biên bản thật → về "Chưa kiểm tra" / "Chưa lập".
 *  - Giữ nguyên mặt bằng, thi công và mọi thay đổi người dùng tự làm.
 *
 * Chạy: npx tsx prisma/reset-sample-quality.ts
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const SAMPLE_FAIL_NOTES = ['Thiếu vít liên kết khung', 'Khe hở keo không đều', 'Khung chưa thẳng đứng', 'Bề mặt nhôm trầy xước', 'TVGS yêu cầu chỉnh lại khe hở và vệ sinh bề mặt'];

const projects = await prisma.project.findMany({ where: { code: { in: ['A', 'B', 'C'] } }, select: { id: true, code: true } });
for (const p of projects) {
  const removed = await prisma.approvalHistory.deleteMany({
    where: { projectId: p.id, entityType: 'position', field: { in: ['qualityStatus', 'signStatus'] }, note: { contains: 'dữ liệu mẫu', mode: 'insensitive' } },
  });
  const stillReal = new Set(
    (await prisma.approvalHistory.findMany({ where: { projectId: p.id, entityType: 'position', field: { in: ['qualityStatus', 'signStatus'] } }, select: { entityId: true }, distinct: ['entityId'] })).map(
      (h) => h.entityId,
    ),
  );
  const candidates = await prisma.productPosition.findMany({
    where: { projectId: p.id, OR: [{ qualityStatus: { not: 'NOT_INSPECTED' } }, { signStatus: { not: 'NOT_CREATED' } }] },
    select: { id: true },
  });
  const ids = candidates.map((c) => c.id).filter((id) => !stillReal.has(id));
  const reset = await prisma.productPosition.updateMany({ where: { id: { in: ids } }, data: { qualityStatus: 'NOT_INSPECTED', signStatus: 'NOT_CREATED' } });
  const notes = await prisma.productPosition.updateMany({ where: { projectId: p.id, note: { in: SAMPLE_FAIL_NOTES } }, data: { note: null } });
  console.log(`Dự án ${p.code}: xoá ${removed.count} dòng lịch sử mẫu, đưa ${reset.count} vị trí về Chưa kiểm tra / Chưa lập, bỏ ${notes.count} ghi chú lỗi mẫu`);
}
await prisma.$disconnect();
