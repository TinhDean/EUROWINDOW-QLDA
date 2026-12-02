/**
 * DỮ LIỆU KIỂM THỬ HIỆU NĂNG — dự án "PERF" cỡ lớn để đo tốc độ danh sách / Dashboard / báo cáo.
 *
 * Khác dữ liệu mẫu A/B/C (đi qua API để xem nghiệp vụ): ở đây ghi thẳng bằng createMany cho nhanh,
 * vì mục đích là TẢI chứ không phải để duyệt luồng. Các tổ hợp trạng thái vẫn hợp lệ (mỗi vị trí thuộc
 * đúng một nhóm tiến độ), lỗi mở nằm ở vị trí đang khắc phục, lỗi đã đóng ở vị trí đã đạt...
 *
 * Quy mô mặc định: 3 Block × 40 tầng × 4 khu × 12 vị trí = 5.760 vị trí,
 * ~120 phiếu nghiệm thu, ~6.000 lần kiểm tra, ~3.000 lỗi, ~25.000 dòng lịch sử / nhật ký.
 *
 *   npx tsx prisma/perf-seed.ts            tạo (bỏ qua nếu đã có)
 *   npx tsx prisma/perf-seed.ts --reset    xoá dự án PERF rồi tạo lại
 *   npx tsx prisma/perf-seed.ts --drop     chỉ xoá dự án PERF
 *   PERF_SCALE=2 npx tsx prisma/perf-seed.ts   gấp đôi số tầng (11.520 vị trí)
 */
import { randomUUID } from 'node:crypto';
import { PrismaClient, type ConstructionStatus, type PositionSignStatus, type Prisma, type QualityStatus, type SiteStatus, type DefectStatus } from '@prisma/client';

const prisma = new PrismaClient();
const CODE = 'PERF';
const SCALE = Number(process.env.PERF_SCALE ?? 1);
const BLOCKS = 3;
const FLOORS = 40 * SCALE;
const AREAS = ['A', 'B', 'C', 'D'];
const PER_AREA = 12;
const PRODUCTS = [
  { code: 'D1', wi: 'CUA' },
  { code: 'D2', wi: 'CUA' },
  { code: 'S1', wi: 'VACH' },
  { code: 'L1', wi: 'LANCAN' },
];

/** Sinh số giả ngẫu nhiên có hạt giống → chạy lại ra đúng bộ dữ liệu như cũ. */
let seed = 20261130;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const pick = <T>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);

/** Ghi theo lô 2.000 dòng — tránh vượt giới hạn tham số của PostgreSQL. */
async function insert<T>(label: string, rows: T[], fn: (batch: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += 2000) await fn(rows.slice(i, i + 2000));
  console.log(`  ${label.padEnd(22)} ${rows.length.toLocaleString('vi-VN')}`);
}

export async function dropPerf() {
  const p = await prisma.project.findUnique({ where: { code: CODE } });
  if (!p) return false;
  const projectId = p.id;
  // Xoá theo thứ tự con → cha (dự án PERF chỉ có các bảng dưới đây)
  await prisma.defectRecheck.deleteMany({ where: { defect: { projectId } } });
  await prisma.defect.deleteMany({ where: { projectId } });
  await prisma.inspectionItem.deleteMany({ where: { round: { projectId } } });
  await prisma.inspectionRound.deleteMany({ where: { projectId } });
  await prisma.installationInspection.deleteMany({ where: { projectId } });
  await prisma.approvalHistory.deleteMany({ where: { projectId } });
  await prisma.activityLog.deleteMany({ where: { projectId } });
  await prisma.notification.deleteMany({ where: { projectId } });
  await prisma.savedFilter.deleteMany({ where: { projectId } });
  await prisma.productPosition.deleteMany({ where: { projectId } });
  await prisma.positionImport.deleteMany({ where: { projectId } });
  await prisma.productType.deleteMany({ where: { projectId } });
  await prisma.area.deleteMany({ where: { projectId } });
  await prisma.floor.deleteMany({ where: { projectId } });
  await prisma.block.deleteMany({ where: { projectId } });
  await prisma.projectMember.deleteMany({ where: { projectId } });
  await prisma.project.delete({ where: { id: projectId } });
  return true;
}

/** Trạng thái một vị trí theo tỉ lệ gần với công trường thật đang thi công dở. */
function statusFor(): { site: SiteStatus; cons: ConstructionStatus; quality: QualityStatus; sign: PositionSignStatus } {
  const r = rnd();
  if (r < 0.1) return { site: 'NOT_READY', cons: 'NO_SITE', quality: 'NOT_INSPECTED', sign: 'NOT_CREATED' };
  if (r < 0.15) return { site: pick(['OBSTRUCTED', 'PENDING'] as const), cons: 'OBSTRUCTED', quality: 'NOT_INSPECTED', sign: 'NOT_CREATED' };
  if (r < 0.3) return { site: pick(['READY', 'QUALIFIED'] as const), cons: pick(['SITE_READY', 'QUALIFIED', 'IN_PROGRESS'] as const), quality: 'NOT_INSPECTED', sign: 'NOT_CREATED' };
  if (r < 0.42) return { site: 'QUALIFIED', cons: 'INSTALLED', quality: pick(['NOT_INSPECTED', 'AWAITING_INTERNAL'] as const), sign: 'NOT_CREATED' };
  if (r < 0.55) return { site: 'QUALIFIED', cons: 'INSTALLED', quality: pick(['FAILED_NEEDS_FIX', 'FIXED_AWAITING_RECHECK', 'SUPERVISOR_REQUESTED_FIX'] as const), sign: 'NOT_CREATED' };
  if (r < 0.75) return { site: 'QUALIFIED', cons: 'INSTALLED', quality: pick(['INTERNAL_PASSED', 'SUBMITTED_TO_SUPERVISOR', 'SUPERVISOR_PASSED'] as const), sign: pick(['CREATED_UNSIGNED', 'SIGNED_INTERNAL'] as const) };
  return { site: 'QUALIFIED', cons: 'INSTALLED', quality: 'SUPERVISOR_PASSED', sign: 'SIGNED_ALL' };
}

const OPEN_DEFECT: DefectStatus[] = ['NEW', 'REPORTED', 'IN_PROGRESS', 'AWAITING_RECHECK'];

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--drop') || args.includes('--reset')) {
    console.log((await dropPerf()) ? 'Đã xoá dự án PERF' : 'Chưa có dự án PERF');
    if (args.includes('--drop')) return;
  }
  if (await prisma.project.findUnique({ where: { code: CODE } })) {
    console.log('Dự án PERF đã có — dùng --reset để tạo lại');
    return;
  }
  const t0 = Date.now();
  const cat = async (type: 'WORK_ITEM' | 'DEFECT_SEVERITY' | 'DEFECT_TYPE') => prisma.category.findMany({ where: { type } });
  const workItems = new Map((await cat('WORK_ITEM')).map((c) => [c.code, c.id]));
  const severities = await cat('DEFECT_SEVERITY');
  const defectTypes = await cat('DEFECT_TYPE');
  const admin = await prisma.user.findFirstOrThrow({ where: { email: 'admin@eurowindow.local' } });

  const project = await prisma.project.create({
    data: {
      code: CODE,
      name: 'Dự án kiểm thử hiệu năng (dữ liệu giả lập)',
      positionCodeRule: 'BL{block}-{floor}-{area}-{product}-{seq:2}',
      defectDueDays: { CRITICAL: 3, MAJOR: 7, MINOR: 14 },
      signWaitDays: 3,
      approvalWaitDays: 7,
      createdById: admin.id,
    },
  });
  const projectId = project.id;
  console.log(`Tạo dự án PERF (${BLOCKS} Block × ${FLOORS} tầng × ${AREAS.length} khu × ${PER_AREA} vị trí)`);

  // Thành viên: chép từ dự án mẫu A để đăng nhập bằng các tài khoản mẫu là thấy ngay
  const a = await prisma.project.findUnique({ where: { code: 'A' }, include: { members: true } });
  const members = (a?.members ?? []).map((m) => ({ projectId, userId: m.userId, role: m.role, isLead: m.isLead }));
  await prisma.projectMember.createMany({ data: members });
  const qaqc = a?.members.find((m) => m.role === 'DOCUMENT_CONTROL')?.userId ?? admin.id;
  const gs = a?.members.find((m) => m.role === 'SITE_SUPERVISOR')?.userId ?? admin.id;

  // Cấu trúc
  const products = PRODUCTS.map((p) => ({ id: randomUUID(), projectId, code: p.code, workItemId: workItems.get(p.wi)!, createdById: admin.id }));
  await prisma.productType.createMany({ data: products });
  const blocks: Prisma.BlockCreateManyInput[] = [];
  const floors: Prisma.FloorCreateManyInput[] = [];
  const areas: Prisma.AreaCreateManyInput[] = [];
  const positions: Prisma.ProductPositionCreateManyInput[] = [];
  for (let b = 1; b <= BLOCKS; b++) {
    const blockId = randomUUID();
    blocks.push({ id: blockId, projectId, code: String(b), name: `Block ${b}`, sortOrder: b });
    for (let f = 1; f <= FLOORS; f++) {
      const floorId = randomUUID();
      const fc = `T${String(f).padStart(2, '0')}`;
      floors.push({ id: floorId, projectId, blockId, code: fc, name: `Tầng ${f}`, sortOrder: f });
      for (const [ai, ac] of AREAS.entries()) {
        const areaId = randomUUID();
        areas.push({ id: areaId, projectId, blockId, floorId, code: ac, name: `Khu ${ac}`, sortOrder: ai });
        for (let s = 1; s <= PER_AREA; s++) {
          const prod = products[(s - 1) % products.length];
          const st = statusFor();
          positions.push({
            id: randomUUID(),
            projectId,
            code: `BL${b}-${fc}-${ac}-${prod.code}-${String(s).padStart(2, '0')}`,
            blockId,
            floorId,
            areaId,
            productTypeId: prod.id,
            axis: `${ac}${s}`,
            seq: s,
            designSize: pick(['1200x2400', '900x2200', '1500x2700', '2400x1100']),
            siteStatus: st.site,
            constructionStatus: st.cons,
            qualityStatus: st.quality,
            signStatus: st.sign,
            createdById: admin.id,
          });
        }
      }
    }
  }
  await insert('Block', blocks, (d) => prisma.block.createMany({ data: d }));
  await insert('Tầng', floors, (d) => prisma.floor.createMany({ data: d }));
  await insert('Khu', areas, (d) => prisma.area.createMany({ data: d }));
  await insert('Vị trí', positions, (d) => prisma.productPosition.createMany({ data: d }));

  // Nghiệm thu: một phiếu nội bộ / tầng cho các vị trí đã vào nghiệm thu
  const inspections: Prisma.InstallationInspectionCreateManyInput[] = [];
  const rounds: Prisma.InspectionRoundCreateManyInput[] = [];
  const defects: Prisma.DefectCreateManyInput[] = [];
  const history: Prisma.ApprovalHistoryCreateManyInput[] = [];
  const logs: Prisma.ActivityLogCreateManyInput[] = [];
  const inspByFloor = new Map<string, string>();
  let inspNo = 0;
  let defectNo = 0;
  const fixing: QualityStatus[] = ['FAILED_NEEDS_FIX', 'FIXED_AWAITING_RECHECK', 'SUPERVISOR_REQUESTED_FIX'];

  for (const p of positions) {
    const age = Math.floor(rnd() * 120);
    history.push(
      { projectId, entityType: 'position', entityId: p.id!, field: 'siteStatus', fromStatus: 'NOT_READY', toStatus: p.siteStatus!, userId: gs, userName: 'Giám sát', createdAt: daysAgo(age + 20) },
      { projectId, entityType: 'position', entityId: p.id!, field: 'constructionStatus', fromStatus: 'NO_SITE', toStatus: p.constructionStatus!, userId: gs, userName: 'Giám sát', createdAt: daysAgo(age + 10) },
    );
    logs.push({ projectId, userId: gs, userName: 'Giám sát', role: 'SITE_SUPERVISOR', action: 'STATUS', entityType: 'position', entityId: p.id!, summary: `Cập nhật tiến độ ${p.code}`, createdAt: daysAgo(age + 10) });
    if (p.qualityStatus === 'NOT_INSPECTED') continue;

    let inspectionId = inspByFloor.get(p.floorId);
    if (!inspectionId) {
      inspectionId = randomUUID();
      inspByFloor.set(p.floorId, inspectionId);
      inspNo++;
      inspections.push({
        id: inspectionId,
        projectId,
        code: `LD-${String(inspNo).padStart(4, '0')}`,
        minutesNo: `BB-NT-${String(inspNo).padStart(4, '0')}`,
        stage: 'INTERNAL',
        workItemId: workItems.get('CUA')!,
        inspectorId: qaqc,
        inspectionDate: daysAgo(age),
        signStatus: pick(['CREATED_UNSIGNED', 'PARTIALLY_SIGNED', 'SIGNED_ALL'] as const),
        minutesCreatedAt: daysAgo(age),
        createdById: qaqc,
      });
    }
    const passed = !fixing.includes(p.qualityStatus!) && p.qualityStatus !== 'AWAITING_INTERNAL';
    const failedFirst = fixing.includes(p.qualityStatus!) || (passed && rnd() < 0.3);
    const r1 = randomUUID();
    rounds.push({
      id: r1,
      projectId,
      inspectionId,
      positionId: p.id!,
      roundNo: 1,
      result: p.qualityStatus === 'AWAITING_INTERNAL' ? 'PENDING' : failedFirst ? 'FAIL' : 'PASS',
      inspectorId: qaqc,
      inspectedAt: daysAgo(age),
      concludedById: qaqc,
      concludedAt: daysAgo(age),
    });
    if (failedFirst) {
      const n = 1 + Math.floor(rnd() * 2);
      for (let k = 0; k < n; k++) {
        const sev = pick(severities);
        const status: DefectStatus = passed ? 'CLOSED' : p.qualityStatus === 'FIXED_AWAITING_RECHECK' ? 'AWAITING_RECHECK' : pick(OPEN_DEFECT);
        const due = daysAgo(age - (sev.code === 'CRITICAL' ? 3 : 10));
        defectNo++;
        defects.push({
          projectId,
          code: `LO-${String(defectNo).padStart(5, '0')}`,
          positionId: p.id!,
          inspectionId,
          roundId: r1,
          source: p.qualityStatus === 'SUPERVISOR_REQUESTED_FIX' ? 'SUPERVISOR' : 'INTERNAL',
          typeId: pick(defectTypes).id,
          severityId: sev.id,
          description: `${pick(defectTypes).name} tại ${p.code}`,
          assigneeId: status === 'NEW' ? null : gs,
          detectedAt: daysAgo(age),
          dueDate: due,
          status,
          statusAt: daysAgo(Math.max(0, age - 2)),
          blocksSubmission: sev.code === 'CRITICAL',
          closedAt: status === 'CLOSED' ? daysAgo(Math.max(0, age - 5)) : null,
          closedById: status === 'CLOSED' ? qaqc : null,
          createdById: qaqc,
        });
      }
      if (passed) {
        rounds.push({ id: randomUUID(), projectId, inspectionId, positionId: p.id!, roundNo: 2, prevRoundId: r1, result: 'PASS', inspectorId: qaqc, inspectedAt: daysAgo(Math.max(0, age - 5)), concludedById: qaqc, concludedAt: daysAgo(Math.max(0, age - 5)) });
      }
    }
    history.push({ projectId, entityType: 'position', entityId: p.id!, field: 'qualityStatus', fromStatus: 'NOT_INSPECTED', toStatus: p.qualityStatus!, userId: qaqc, userName: 'QA/QC', createdAt: daysAgo(age) });
    logs.push({ projectId, userId: qaqc, userName: 'QA/QC', role: 'DOCUMENT_CONTROL', action: 'CONFIRM', entityType: 'installation_inspection', entityId: inspectionId, summary: `Kết luận ${p.code}`, createdAt: daysAgo(age) });
  }
  await insert('Phiếu nghiệm thu', inspections, (d) => prisma.installationInspection.createMany({ data: d }));
  await insert('Lần kiểm tra', rounds, (d) => prisma.inspectionRound.createMany({ data: d }));
  await insert('Lỗi', defects, (d) => prisma.defect.createMany({ data: d }));
  await insert('Lịch sử trạng thái', history, (d) => prisma.approvalHistory.createMany({ data: d }));
  await insert('Nhật ký thao tác', logs, (d) => prisma.activityLog.createMany({ data: d }));
  console.log(`Xong sau ${((Date.now() - t0) / 1000).toFixed(1)} giây`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
