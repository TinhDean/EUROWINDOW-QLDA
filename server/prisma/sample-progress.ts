/**
 * Tiến độ mẫu cho các vị trí của dự án mẫu A, B, C — để thử bộ lọc, Dashboard, trang chi tiết.
 *
 * Quy luật (giống thực tế công trường, luôn hợp lệ giữa ba nhóm trạng thái):
 *  - Tầng thấp làm trước, tầng cao chưa có mặt bằng; Block 2 chậm hơn Block 1.
 *  - Cửa đi D1 và cửa sổ S1 (cái thứ 1) đi trước; cửa sổ thứ 2, vách kính VK1, lan can LC1 đi sau.
 *  - Xen các trường hợp: bị vướng/cấn, chờ xử lý mặt bằng.
 *  - Chỉ gán mặt bằng và thi công (tối đa "Đã lắp đặt"); chất lượng và biên bản chỉ có khi lập phiếu nghiệm thu thật.
 *  - Mỗi bước ghi lịch sử (ApprovalHistory) với ghi chú "Dữ liệu mẫu".
 *
 * Chỉ áp dụng cho vị trí còn ở trạng thái ban đầu và chưa có lịch sử → không ghi đè dữ liệu người dùng.
 * Chạy riêng: `npx tsx prisma/sample-progress.ts` (chạy lại nhiều lần không sao).
 */
import type { Prisma, PrismaClient, ConstructionStatus, PositionSignStatus, QualityStatus, SiteStatus } from '@prisma/client';

type Stage =
  | 'NO_SITE'
  | 'SITE_READY'
  | 'OBSTRUCTED'
  | 'SITE_PENDING'
  | 'QUALIFIED'
  | 'IN_PROGRESS'
  | 'INSTALLED'
  | 'AWAIT_INTERNAL'
  | 'FAILED'
  | 'FIXED'
  | 'INTERNAL_PASSED'
  | 'SUBMITTED'
  | 'SUPERVISOR_FIX'
  | 'SUPERVISOR_PASSED'
  | 'COMPLETED';

/** Các giai đoạn chất lượng — không giả lập, vì phải có phiếu nghiệm thu thật đi kèm. */
const QUALITY_STAGES: Stage[] = ['AWAIT_INTERNAL', 'FAILED', 'FIXED', 'INTERNAL_PASSED', 'SUBMITTED', 'SUPERVISOR_FIX', 'SUPERVISOR_PASSED', 'COMPLETED'];

/** Đường đi chính theo mức tiến độ 0..9. */
const MAIN_PATH: Stage[] = ['NO_SITE', 'SITE_READY', 'QUALIFIED', 'IN_PROGRESS', 'INSTALLED', 'AWAIT_INTERNAL', 'INTERNAL_PASSED', 'SUBMITTED', 'SUPERVISOR_PASSED', 'COMPLETED'];

/** Mức tiến độ theo tầng (index = tầng - 1), theo dự án và Block. */
const FLOOR_LEVELS: Record<string, Record<string, number[]>> = {
  A: { '1': [9, 8, 6, 4, 2], '2': [7, 5, 3, 1, 0] },
  B: { '1': [8, 6, 3, 1] },
  C: { '1': [9, 5, 2] },
};
/** Lệch theo phòng (B1, B2, B3, A1, C1, B4, B5, B6, A2) để mỗi tầng không đồng loạt. */
const ROOM_OFFSET: Record<string, number> = { B1: 0, B2: 0, B3: -1, A1: 0, C1: -1, B4: 1, B5: 0, B6: -1, A2: 0 };
const ROOM_AXIS: Record<string, string> = { B1: '1-2', B2: '2-3', B3: '3-4', A1: '4-5', C1: '5-6', B4: '6-7', B5: '7-8', B6: '8-9', A2: '9-10' };
const DESIGN_SIZE: Record<string, string> = { D1: '900x2200', S1: '1200x1500', VK1: '2400x2700', LC1: '3000x1100' };

const OBSTRUCTED_NOTES = ['Ô chờ nhỏ hơn bản vẽ 20mm', 'Vướng ống kỹ thuật âm tường', 'Chưa tháo dỡ giàn giáo', 'Cao độ sàn hoàn thiện chưa đúng'];
const FAILED_NOTES = ['Thiếu vít liên kết khung', 'Khe hở keo không đều', 'Khung chưa thẳng đứng', 'Bề mặt nhôm trầy xước'];

/** Băm ổn định theo mã vị trí — để ngoại lệ phân bố đều nhưng chạy lại vẫn giống nhau. */
function hash(s: string) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

function stageFor(project: string, block: string, floorIdx: number, room: string, product: string, seq: number, code: string): Stage {
  const base = FLOOR_LEVELS[project]?.[block]?.[floorIdx] ?? 0;
  const productOffset = product === 'VK1' ? -1 : product === 'LC1' ? -2 : product === 'S1' && seq > 1 ? -1 : 0;
  const level = Math.max(0, Math.min(9, base + (ROOM_OFFSET[room] ?? 0) + productOffset));
  const h = hash(code);
  // Ngoại lệ theo từng giai đoạn
  if (level <= 1 && h % 6 === 0) return 'OBSTRUCTED';
  if (level <= 1 && h % 9 === 1) return 'SITE_PENDING';
  if (level === 5 && h % 3 === 0) return 'FAILED';
  if (level === 5 && h % 3 === 1) return 'FIXED';
  if (level === 7 && h % 3 === 0) return 'SUPERVISOR_FIX';
  return MAIN_PATH[level];
}

interface Step {
  field: 'siteStatus' | 'constructionStatus' | 'qualityStatus' | 'signStatus';
  to: string;
  by: 'GS' | 'QAQC';
  note?: string;
}

/** Chuỗi bước từ trạng thái ban đầu tới giai đoạn đích (để ghi lịch sử theo thứ tự). */
function stepsTo(stage: Stage, note: string | undefined): Step[] {
  const s: Step[] = [];
  const site = (to: SiteStatus, n?: string) => s.push({ field: 'siteStatus', to, by: 'GS', note: n });
  const con = (to: ConstructionStatus) => s.push({ field: 'constructionStatus', to, by: 'GS' });
  const q = (to: QualityStatus, n?: string) => s.push({ field: 'qualityStatus', to, by: 'QAQC', note: n });
  const sign = (to: PositionSignStatus) => s.push({ field: 'signStatus', to, by: 'QAQC' });

  if (stage === 'NO_SITE') return s;
  if (stage === 'OBSTRUCTED') {
    site('OBSTRUCTED', note);
    con('OBSTRUCTED');
    return s;
  }
  if (stage === 'SITE_PENDING') {
    site('READY');
    con('SITE_READY');
    site('PENDING', note);
    return s;
  }
  site('READY');
  con('SITE_READY');
  if (stage === 'SITE_READY') return s;
  site('QUALIFIED');
  con('QUALIFIED');
  if (stage === 'QUALIFIED') return s;
  con('IN_PROGRESS');
  if (stage === 'IN_PROGRESS') return s;
  con('INSTALLED');
  if (stage === 'INSTALLED') return s;
  q('AWAITING_INTERNAL');
  sign('CREATED_UNSIGNED');
  if (stage === 'AWAIT_INTERNAL') return s;
  if (stage === 'FAILED') {
    q('FAILED_NEEDS_FIX', note);
    return s;
  }
  if (stage === 'FIXED') {
    q('FAILED_NEEDS_FIX', note);
    q('FIXED_AWAITING_RECHECK', 'Đội thi công đã khắc phục');
    return s;
  }
  q('INTERNAL_PASSED');
  sign('SIGNED_INTERNAL');
  if (stage === 'INTERNAL_PASSED') return s;
  q('SUBMITTED_TO_SUPERVISOR');
  if (stage === 'SUBMITTED') return s;
  if (stage === 'SUPERVISOR_FIX') {
    q('SUPERVISOR_REQUESTED_FIX', note);
    return s;
  }
  q('SUPERVISOR_PASSED');
  if (stage === 'SUPERVISOR_PASSED') return s;
  sign('SIGNED_ALL');
  return s;
}

const DEFAULTS = { siteStatus: 'NOT_READY', constructionStatus: 'NO_SITE', qualityStatus: 'NOT_INSPECTED', signStatus: 'NOT_CREATED' } as const;

export async function applySampleProgress(prisma: PrismaClient) {
  const users = await prisma.user.findMany({ where: { email: { in: ['gs@eurowindow.local', 'qaqc@eurowindow.local'] } } });
  const gs = users.find((u) => u.email.startsWith('gs'));
  const qaqc = users.find((u) => u.email.startsWith('qaqc'));
  let updated = 0;

  for (const projectCode of Object.keys(FLOOR_LEVELS)) {
    const project = await prisma.project.findUnique({ where: { code: projectCode } });
    if (!project || project.voidedAt) continue;
    const positions = await prisma.productPosition.findMany({
      where: { projectId: project.id, voidedAt: null, ...DEFAULTS },
      include: { block: true, floor: true, area: true, productType: true },
    });
    const withHistory = new Set(
      (
        await prisma.approvalHistory.findMany({
          where: { projectId: project.id, entityType: 'position' },
          select: { entityId: true },
          distinct: ['entityId'],
        })
      ).map((h) => h.entityId),
    );

    const history: Prisma.ApprovalHistoryCreateManyInput[] = [];
    for (const p of positions) {
      if (withHistory.has(p.id)) continue;
      const floorIdx = p.floor.sortOrder - 1;
      // Trạng thái chất lượng / biên bản chỉ sinh ra từ phiếu nghiệm thu thật (giai đoạn 4) — mẫu dừng ở "Đã lắp đặt"
      const rawStage = stageFor(projectCode, p.block.code, floorIdx, p.area.code, p.productType.code, p.seq ?? 1, p.code);
      const stage: Stage = QUALITY_STAGES.includes(rawStage) ? 'INSTALLED' : rawStage;
      const h = hash(p.code);
      const note =
        stage === 'OBSTRUCTED' || stage === 'SITE_PENDING'
          ? OBSTRUCTED_NOTES[h % OBSTRUCTED_NOTES.length]
          : stage === 'FAILED' || stage === 'FIXED'
            ? FAILED_NOTES[h % FAILED_NOTES.length]
            : stage === 'SUPERVISOR_FIX'
              ? 'TVGS yêu cầu chỉnh lại khe hở và vệ sinh bề mặt'
              : undefined;
      const steps = stepsTo(stage, note);

      const final: Record<string, string> = { ...DEFAULTS };
      // Mốc thời gian: tầng càng thấp càng làm sớm; mỗi bước cách nhau ~2 ngày
      const start = Date.now() - (60 - floorIdx * 8 - (p.block.sortOrder - 1) * 5) * 86_400_000;
      steps.forEach((st, i) => {
        history.push({
          projectId: project.id,
          entityType: 'position',
          entityId: p.id,
          field: st.field,
          fromStatus: final[st.field],
          toStatus: st.to,
          userId: st.by === 'GS' ? gs?.id : qaqc?.id,
          userName: st.by === 'GS' ? gs?.fullName : qaqc?.fullName,
          role: st.by === 'GS' ? 'SITE_SUPERVISOR' : 'DOCUMENT_CONTROL',
          note: st.note ? `${st.note} (dữ liệu mẫu)` : 'Dữ liệu mẫu',
          createdAt: new Date(start + i * 2 * 86_400_000 + (h % 600) * 60_000),
        });
        final[st.field] = st.to;
      });

      await prisma.productPosition.update({
        where: { id: p.id },
        data: {
          siteStatus: final.siteStatus as SiteStatus,
          constructionStatus: final.constructionStatus as ConstructionStatus,
          qualityStatus: final.qualityStatus as QualityStatus,
          signStatus: final.signStatus as PositionSignStatus,
          axis: p.axis ?? ROOM_AXIS[p.area.code] ?? null,
          designSize: p.designSize ?? DESIGN_SIZE[p.productType.code] ?? null,
          drawingRef: p.drawingRef ?? `SD-BL${p.block.code}-${p.productType.code} Rev.00`,
          note: p.note ?? note ?? null,
        },
      });
      updated++;
    }
    if (history.length) await prisma.approvalHistory.createMany({ data: history });
  }
  return updated;
}

// Chạy trực tiếp: npx tsx prisma/sample-progress.ts
if (process.argv[1]?.replace(/\\/g, '/').endsWith('prisma/sample-progress.ts')) {
  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient();
  const n = await applySampleProgress(prisma);
  console.log(`Đã gán tiến độ mẫu cho ${n} vị trí`);
  await prisma.$disconnect();
}
