/**
 * Dữ liệu khởi tạo: danh mục mặc định (mục 3.4, 4.1, 5.1, 7.2), tài khoản Admin,
 * và một dự án mẫu với bốn vai trò để chạy thử. Chạy lại nhiều lần không tạo trùng.
 * Không khởi tạo bất kỳ dung sai / tiêu chí kỹ thuật nào (nguyên tắc 1.2.2).
 */
import { PrismaClient, type CategoryType, type ProjectRole } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { applySampleProgress } from './sample-progress.js';
import { applySampleChecklists } from './sample-checklists.js';
import { applySampleWorkflow } from './sample-workflow.js';

const prisma = new PrismaClient();

const CATEGORIES: Record<CategoryType, { code: string; name: string; groupName?: string }[]> = {
  WORK_ITEM: [
    { code: 'CUA', name: 'Cửa nhôm kính' },
    { code: 'VACH', name: 'Vách kính' },
    { code: 'STICK', name: 'Vách Stick' },
    { code: 'LANCAN', name: 'Lan can kính' },
    { code: 'KHAC', name: 'Các hạng mục khác' },
  ],
  DOCUMENT_TYPE: [
    { code: 'SD', name: 'Bản vẽ thi công (Shop Drawing)' },
    { code: 'MS', name: 'Biện pháp thi công' },
    { code: 'SAFETY', name: 'Biện pháp an toàn' },
    { code: 'MAT', name: 'Hồ sơ vật liệu' },
    { code: 'CAT', name: 'Catalogue sản phẩm' },
    { code: 'CQ', name: 'Chứng chỉ chất lượng (CQ)' },
    { code: 'CO', name: 'Chứng nhận xuất xứ (CO)' },
    { code: 'SPEC', name: 'Tài liệu kỹ thuật, chỉ dẫn kỹ thuật' },
    { code: 'STD', name: 'Tiêu chuẩn áp dụng' },
    { code: 'MSUB', name: 'Hồ sơ trình duyệt vật liệu' },
    { code: 'SAMPLE', name: 'Hồ sơ phê duyệt mẫu' },
    { code: 'OTHER', name: 'Các tài liệu QA/QC khác' },
  ],
  MATERIAL_TYPE: [
    { code: 'AL', name: 'Thanh nhôm định hình' },
    { code: 'GLASS', name: 'Kính' },
    { code: 'HW', name: 'Phụ kiện cửa' },
    { code: 'GASKET', name: 'Gioăng cao su' },
    { code: 'SEALANT', name: 'Keo Silicone' },
    { code: 'FIX', name: 'Vít, bulong và phụ kiện liên kết' },
    { code: 'AUX', name: 'Vật tư phụ trợ khác' },
  ],
  UNIT: [
    { code: 'M', name: 'm' },
    { code: 'M2', name: 'm²' },
    { code: 'BO', name: 'bộ' },
    { code: 'CAY', name: 'cây' },
    { code: 'CAI', name: 'cái' },
    { code: 'TAM', name: 'tấm' },
    { code: 'CHAI', name: 'chai' },
    { code: 'KG', name: 'kg' },
  ],
  WORK_TYPE: [
    { code: 'SITE', name: 'Kiểm tra mặt bằng' },
    { code: 'FRAME', name: 'Lắp khung' },
    { code: 'GLAZING', name: 'Lắp kính' },
    { code: 'FINISH', name: 'Hoàn thiện' },
  ],
  DEFECT_TYPE: [
    { code: 'OPENING_SMALL', name: 'Ô chờ nhỏ hơn kích thước yêu cầu', groupName: 'Mặt bằng' },
    { code: 'FRAME_POSITION', name: 'Khung lắp sai vị trí', groupName: 'Lắp khung' },
    { code: 'FRAME_PLUMB', name: 'Khung không thẳng đứng', groupName: 'Lắp khung' },
    { code: 'DOOR_SCRAPE', name: 'Cửa bị cấn sàn', groupName: 'Vận hành' },
    { code: 'COLOR', name: 'Sai màu nhôm so với bản vẽ được duyệt', groupName: 'Vật tư' },
    { code: 'MISSING_SCREW', name: 'Thiếu vít liên kết', groupName: 'Liên kết' },
    { code: 'SEALANT', name: 'Lỗi bơm keo', groupName: 'Hoàn thiện' },
    { code: 'GROUT', name: 'Lỗi chèn vữa', groupName: 'Hoàn thiện' },
    { code: 'FINISH', name: 'Lỗi hoàn thiện', groupName: 'Hoàn thiện' },
  ],
  DEFECT_SEVERITY: [
    { code: 'CRITICAL', name: 'Nghiêm trọng' },
    { code: 'MAJOR', name: 'Lớn' },
    { code: 'MINOR', name: 'Nhỏ' },
  ],
  FIELD_TEST_TYPE: [
    { code: 'WATER', name: 'Thử nước' },
    { code: 'PULL', name: 'Thử kéo keo' },
  ],
};

async function main() {
  for (const [type, items] of Object.entries(CATEGORIES) as [CategoryType, (typeof CATEGORIES)[CategoryType]][]) {
    for (const [i, c] of items.entries()) {
      await prisma.category.upsert({
        where: { type_code: { type, code: c.code } },
        update: {},
        create: { type, code: c.code, name: c.name, groupName: c.groupName, sortOrder: i + 1 },
      });
    }
  }

  const org = async (name: string, type: 'INVESTOR' | 'GENERAL_CONTRACTOR' | 'FACADE_CONTRACTOR' | 'SUPERVISOR') =>
    prisma.organization.upsert({ where: { name_type: { name, type } }, update: {}, create: { name, type } });
  const facade = await org('Eurowindow', 'FACADE_CONTRACTOR');
  const investor = await org('Chủ đầu tư mẫu', 'INVESTOR');
  const gc = await org('Tổng thầu mẫu', 'GENERAL_CONTRACTOR');
  const tvgs = await org('Tư vấn giám sát mẫu', 'SUPERVISOR');
  // Nhà cung cấp mẫu (tên giả định)
  for (const name of ['Công ty Nhôm định hình Mẫu', 'Công ty Kính an toàn Mẫu', 'Công ty Phụ kiện cửa Mẫu', 'Công ty Keo & Gioăng Mẫu']) {
    await prisma.organization.upsert({ where: { name_type: { name, type: 'SUPPLIER' } }, update: {}, create: { name, type: 'SUPPLIER' } });
  }

  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? 'Admin@123';
  const demoPassword = process.env.SEED_DEMO_PASSWORD ?? 'Demo@1234';
  const admin = await prisma.user.upsert({
    where: { email: 'admin@eurowindow.local' },
    update: {},
    create: { fullName: 'Quản trị hệ thống', email: 'admin@eurowindow.local', passwordHash: await bcrypt.hash(adminPassword, 10), isAdmin: true, organizationId: facade.id },
  });

  // ───── Dữ liệu mẫu: dự án A, B, C ─────
  // Block và tầng đánh số; khu vực theo phòng; mã vị trí dạng BL1-T05-B1-D1-01
  // (Block 1 · Tầng 5 · Phòng B1 · mã sản phẩm D1 · số thứ tự 01).
  const ROOMS = ['B1', 'B2', 'B3', 'A1', 'C1', 'B4', 'B5', 'B6', 'A2'];
  const workItem = async (code: string) => (await prisma.category.findUniqueOrThrow({ where: { type_code: { type: 'WORK_ITEM', code } } })).id;
  const PRODUCTS = [
    { code: 'D1', workItem: 'CUA', description: 'Cửa đi nhôm kính 1 cánh' },
    { code: 'S1', workItem: 'CUA', description: 'Cửa sổ nhôm kính mở quay' },
    { code: 'VK1', workItem: 'VACH', description: 'Vách kính cố định' },
    { code: 'LC1', workItem: 'LANCAN', description: 'Lan can kính ban công' },
  ];
  /** Sản phẩm lắp trong mỗi phòng (mẫu): mọi phòng có 1 cửa đi + 2 cửa sổ; phòng A có vách kính; phòng C có lan can. */
  const productsForRoom = (room: string) => [
    { product: 'D1', qty: 1 },
    { product: 'S1', qty: 2 },
    ...(room.startsWith('A') ? [{ product: 'VK1', qty: 1 }] : []),
    ...(room.startsWith('C') ? [{ product: 'LC1', qty: 1 }] : []),
  ];
  const SAMPLE_PROJECTS = [
    { code: 'A', name: 'Dự án A - Tòa văn phòng', blocks: 2, floors: 5 },
    { code: 'B', name: 'Dự án B - Chung cư', blocks: 1, floors: 4 },
    { code: 'C', name: 'Dự án C - Khách sạn', blocks: 1, floors: 3 },
  ];
  const RULE = 'BL{block}-{floor}-{area}-{product}-{seq:2}';
  const projects = [];
  for (const sp of SAMPLE_PROJECTS) {
    const project = await prisma.project.upsert({
      where: { code: sp.code },
      update: {},
      create: {
        code: sp.code,
        name: sp.name,
        investorId: investor.id,
        generalContractorId: gc.id,
        facadeContractorId: facade.id,
        supervisorId: tvgs.id,
        startDate: new Date('2026-01-01'),
        status: 'ACTIVE',
        positionCodeRule: RULE,
        createdById: admin.id,
      },
    });
    projects.push(project);
    if ((await prisma.productPosition.count({ where: { projectId: project.id } })) > 0) continue;
    const ptIds: Record<string, string> = {};
    for (const p of PRODUCTS) {
      const pt = await prisma.productType.upsert({
        where: { projectId_code: { projectId: project.id, code: p.code } },
        update: {},
        create: { projectId: project.id, code: p.code, workItemId: await workItem(p.workItem), description: p.description, createdById: admin.id },
      });
      ptIds[p.code] = pt.id;
    }
    const positions = [];
    for (let b = 1; b <= sp.blocks; b++) {
      const block = await prisma.block.upsert({ where: { projectId_code: { projectId: project.id, code: String(b) } }, update: {}, create: { projectId: project.id, code: String(b), name: `Block ${b}`, sortOrder: b, createdById: admin.id } });
      for (let f = 1; f <= sp.floors; f++) {
        const floorCode = `T${String(f).padStart(2, '0')}`;
        const floor = await prisma.floor.upsert({ where: { blockId_code: { blockId: block.id, code: floorCode } }, update: {}, create: { projectId: project.id, blockId: block.id, code: floorCode, name: `Tầng ${f}`, sortOrder: f, createdById: admin.id } });
        for (const [i, room] of ROOMS.entries()) {
          const area = await prisma.area.upsert({ where: { floorId_code: { floorId: floor.id, code: room } }, update: {}, create: { projectId: project.id, blockId: block.id, floorId: floor.id, code: room, name: `Phòng ${room}`, sortOrder: i + 1, createdById: admin.id } });
          for (const { product, qty } of productsForRoom(room)) {
            for (let seq = 1; seq <= qty; seq++) {
              positions.push({
                projectId: project.id,
                code: `BL${b}-${floorCode}-${room}-${product}-${String(seq).padStart(2, '0')}`,
                blockId: block.id,
                floorId: floor.id,
                areaId: area.id,
                productTypeId: ptIds[product],
                seq,
                createdById: admin.id,
              });
            }
          }
        }
      }
    }
    await prisma.productPosition.createMany({ data: positions, skipDuplicates: true });
  }

  // Bảng mã duyệt mặc định cho mọi dự án chưa có (quản trị dự án sửa theo tư vấn)
  for (const p of await prisma.project.findMany({ select: { id: true } })) {
    if ((await prisma.approvalCode.count({ where: { projectId: p.id } })) === 0) {
      await prisma.approvalCode.createMany({
        data: [
          { projectId: p.id, code: 'A', description: 'Duyệt', group: 'APPROVED', sortOrder: 1 },
          { projectId: p.id, code: 'B', description: 'Duyệt kèm ý kiến', group: 'APPROVED_WITH_COMMENTS', sortOrder: 2 },
          { projectId: p.id, code: 'C', description: 'Không duyệt', group: 'REJECTED', sortOrder: 3 },
        ],
      });
    }
  }

  const demoUsers:{ email: string; fullName: string; role: ProjectRole; isLead?: boolean }[] = [
    { email: 'gdda@eurowindow.local', fullName: 'Nguyễn Văn Giám Đốc', role: 'PROJECT_DIRECTOR' },
    { email: 'cht@eurowindow.local', fullName: 'Trần Văn Chỉ Huy', role: 'SITE_COMMANDER' },
    { email: 'qaqc@eurowindow.local', fullName: 'Lê Thị Hồ Sơ', role: 'DOCUMENT_CONTROL', isLead: true },
    { email: 'gs@eurowindow.local', fullName: 'Phạm Văn Giám Sát', role: 'SITE_SUPERVISOR' },
  ];
  for (const u of demoUsers) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: {},
      create: { fullName: u.fullName, email: u.email, passwordHash: await bcrypt.hash(demoPassword, 10), organizationId: facade.id },
    });
    for (const project of projects) {
      await prisma.projectMember.upsert({
        where: { projectId_userId: { projectId: project.id, userId: user.id } },
        update: {},
        create: { projectId: project.id, userId: user.id, role: u.role, isLead: u.isLead ?? false, createdById: admin.id },
      });
    }
  }
  const progressed = await applySampleProgress(prisma);
  if (progressed) console.log(`Đã gán tiến độ mẫu cho ${progressed} vị trí`);
  const checklists = await applySampleChecklists(prisma);
  if (checklists) console.log(`Đã tạo ${checklists} checklist mẫu cho dự án A`);
  // Dữ liệu theo luồng nghiệp vụ (chạy qua API) — bỏ qua khi chạy kiểm thử để kiểm thử nhanh và độc lập
  if (!process.env.SKIP_SAMPLE_WORKFLOW) {
    const flow = await applySampleWorkflow(prisma);
    if (flow) for (const line of flow) console.log(line);
  }
  console.log('Seed xong. Admin: admin@eurowindow.local /', adminPassword, '— người dùng mẫu: mật khẩu', demoPassword);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
