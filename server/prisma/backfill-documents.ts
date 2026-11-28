/**
 * Tính lại các trường phi chuẩn hoá của mọi hồ sơ (revision mới nhất, revision hiệu lực, nhóm mã).
 * Chạy sau khi nâng cấp schema: `npx tsx prisma/backfill-documents.ts`. Chạy lại nhiều lần không sao.
 */
import { prisma } from '../src/db.js';
import { syncDocument } from '../src/lib/documents.js';

const docs = await prisma.document.findMany({ select: { id: true } });
for (const d of docs) await syncDocument(prisma, d.id);
console.log(`Đã tính lại ${docs.length} hồ sơ`);
await prisma.$disconnect();
