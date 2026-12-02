import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requirePerm } from '../middleware/auth.js';
import { param, q } from '../lib/http.js';
import { badRequest, notFound } from '../lib/errors.js';
import { MAX_EXPORT_ROWS, describeFilter, sendWorkbook, stamp, xlDate } from '../lib/excel.js';
import { PROGRESS_KEYS, PROGRESS_LABEL, parseReportFilter, positionScope, progressOf } from '../lib/progress.js';
import { QUALITY_LABEL, STAGE_LABEL } from '../lib/installationWorkflow.js';
import { DEFECT_STATUS_LABEL, OPEN_STATUSES, SOURCE_LABEL, isOverdue } from '../lib/defectWorkflow.js';
import { STATUS_LABEL as DOC_STATUS_LABEL } from '../lib/documentWorkflow.js';
import { DISPOSITION_LABEL, INSPECTION_STATUS_LABEL, LINE_RESULT_LABEL, lotUsability } from '../lib/materialWorkflow.js';
import { buildWhere as positionWhere } from './positions.js';
import { documentWhere } from './documents.js';
import { listWhere as materialWhere } from './materials.js';
import { installationWhere } from './installations.js';
import { listWhere as defectWhere } from './defects.js';

export const reportsRouter = Router({ mergeParams: true });

const SITE: Record<string, string> = { NOT_READY: 'Chưa có mặt bằng', READY: 'Đã có mặt bằng', OBSTRUCTED: 'Bị vướng/cấn', QUALIFIED: 'Đạt điều kiện thi công', PENDING: 'Chờ xử lý' };
const CONSTRUCTION: Record<string, string> = { NO_SITE: 'Chưa có mặt bằng', SITE_READY: 'Đã có mặt bằng', OBSTRUCTED: 'Bị vướng/cấn', QUALIFIED: 'Đạt điều kiện thi công', IN_PROGRESS: 'Đang thi công', INSTALLED: 'Đã lắp đặt' };
const SIGN: Record<string, string> = { NOT_CREATED: 'Chưa lập', CREATED_UNSIGNED: 'Đã lập chưa ký', SIGNED_INTERNAL: 'Đã ký nội bộ', SIGNED_ALL: 'Đã ký đủ các bên' };
const MINUTES: Record<string, string> = { NOT_CREATED: 'Chưa lập', CREATED_UNSIGNED: 'Đã lập chưa ký', PARTIALLY_SIGNED: 'Đã ký một phần', SIGNED_ALL: 'Đã ký đủ' };
const SUPERVISOR: Record<string, string> = { NOT_SUBMITTED: 'Chưa trình', SUBMITTED: 'Đã trình tư vấn', ACCEPTED: 'Tư vấn xác nhận đạt', REJECTED: 'Tư vấn không chấp nhận' };
const GROUP: Record<string, string> = { APPROVED: 'A — Duyệt', APPROVED_WITH_COMMENTS: 'B — Duyệt kèm ý kiến', REJECTED: 'C — Không duyệt' };
const ROUND: Record<string, string> = { PENDING: 'Đang kiểm tra', PASS: 'Đạt', FAIL: 'Không đạt' };
/** Ngày ghi vào Excel là ô ngày thật (lọc / sắp xếp được), hiển thị dd/mm/yyyy. */
const d = xlDate;
const LOT_USABLE: Record<string, string> = { USABLE: 'Được dùng', USABLE_CONDITIONAL: 'Được dùng có điều kiện', NOT_YET: 'Chưa được dùng', BLOCKED: 'Không được dùng' };
/** Nhãn giá trị bộ lọc để dòng "Bộ lọc" trong file ghi bằng chữ thay vì mã. */
const POSITION_LABELS = { progress: PROGRESS_LABEL, siteStatus: SITE, constructionStatus: CONSTRUCTION, qualityStatus: QUALITY_LABEL as Record<string, string>, signStatus: SIGN };

// ═════════════════════ Ma trận ═════════════════════

/** Ma trận Block × tầng: mỗi ô là một tầng, đếm vị trí theo nhóm tiến độ (mục 8). */
reportsRouter.get('/reports/matrix', async (req, res) => {
  const projectId = req.ctx!.project.id;
  const f = parseReportFilter(req.query as Record<string, unknown>);
  const [blocks, positions] = await Promise.all([
    prisma.block.findMany({
      where: { projectId, ...(f.blockId ? { id: f.blockId } : {}) },
      include: { floors: { orderBy: [{ sortOrder: 'desc' }, { code: 'desc' }], select: { id: true, code: true, name: true, sortOrder: true } } },
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
    }),
    // Gom theo (tầng × 4 nhóm trạng thái) trong database — vài trăm tổ hợp thay vì tải từng vị trí
    prisma.productPosition.groupBy({ by: ['floorId', 'siteStatus', 'constructionStatus', 'qualityStatus', 'signStatus'], where: positionScope(projectId, { ...f, floorId: undefined }), _count: true }),
  ]);
  const byFloor = new Map<string, Record<string, number>>();
  for (const p of positions) {
    const m = byFloor.get(p.floorId) ?? {};
    const k = progressOf(p);
    m[k] = (m[k] ?? 0) + p._count;
    byFloor.set(p.floorId, m);
  }
  res.json({
    keys: PROGRESS_KEYS,
    labels: PROGRESS_LABEL,
    blocks: blocks.map((b) => ({
      id: b.id,
      code: b.code,
      floors: b.floors.map((fl) => {
        const progress = byFloor.get(fl.id) ?? {};
        return { ...fl, progress, total: Object.values(progress).reduce((s, n) => s + n, 0) };
      }),
    })),
  });
});

/** Ma trận vị trí của một tầng: mỗi ô là một vị trí, theo phòng/khu vực (mục 12 — màn hình đặc thù). */
reportsRouter.get('/reports/floor/:floorId', async (req, res) => {
  const projectId = req.ctx!.project.id;
  const floor = await prisma.floor.findFirst({ where: { id: param(req, 'floorId'), projectId }, include: { block: { select: { code: true } } } });
  if (!floor) throw notFound('Không tìm thấy tầng');
  const workItemId = q(req, 'workItemId');
  const [areas, defects] = await Promise.all([
    prisma.area.findMany({
      where: { floorId: floor.id },
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
      include: {
        positions: {
          where: { voidedAt: null, ...(workItemId ? { productType: { workItemId } } : {}) },
          orderBy: { code: 'asc' },
          select: { id: true, code: true, siteStatus: true, constructionStatus: true, qualityStatus: true, signStatus: true, productType: { select: { code: true, workItem: { select: { name: true } } } } },
        },
      },
    }),
    prisma.defect.groupBy({ by: ['positionId'], where: { projectId, voidedAt: null, status: { in: OPEN_STATUSES }, position: { floorId: floor.id } }, _count: true }),
  ]);
  const openDefects = new Map(defects.map((x) => [x.positionId, x._count]));
  res.json({
    floor: { id: floor.id, code: floor.code, name: floor.name, blockCode: floor.block.code },
    labels: PROGRESS_LABEL,
    areas: areas.map((a) => ({
      id: a.id,
      code: a.code,
      name: a.name,
      positions: a.positions.map((p) => ({ ...p, progress: progressOf(p), openDefects: openDefects.get(p.id) ?? 0 })),
    })),
  });
});

// ═════════════════════ Xuất Excel (đúng danh sách đang lọc) ═════════════════════

/**
 * Bảng tra tên của dự án (Block, tầng, khu, loại sản phẩm, danh mục, đơn vị, người dùng — chỉ vài trăm dòng),
 * tải một lần rồi ghép trong bộ nhớ. Thay cho include lồng nhau: với 5.760 vị trí, include mất ~1,5 giây,
 * còn đọc cột thường + bảng tra chỉ ~0,3 giây (đo bằng scripts/bench.ts).
 */
async function lookups(projectId: string) {
  const [blocks, floors, areas, products, categories, orgs, users] = await Promise.all([
    prisma.block.findMany({ where: { projectId }, select: { id: true, code: true } }),
    prisma.floor.findMany({ where: { projectId }, select: { id: true, code: true } }),
    prisma.area.findMany({ where: { projectId }, select: { id: true, code: true } }),
    prisma.productType.findMany({ where: { projectId }, select: { id: true, code: true, workItem: { select: { name: true } } } }),
    prisma.category.findMany({ select: { id: true, code: true, name: true } }),
    prisma.organization.findMany({ select: { id: true, name: true } }),
    prisma.user.findMany({ select: { id: true, fullName: true } }),
  ]);
  const code = (xs: { id: string; code: string }[]) => new Map(xs.map((x) => [x.id, x.code]));
  return {
    block: code(blocks),
    floor: code(floors),
    area: code(areas),
    product: new Map(products.map((x) => [x.id, { code: x.code, workItem: x.workItem.name }])),
    category: new Map(categories.map((x) => [x.id, x])),
    org: new Map(orgs.map((x) => [x.id, x.name])),
    user: new Map(users.map((x) => [x.id, x.fullName])),
  };
}

reportsRouter.get('/exports/positions.xlsx', requirePerm('REPORT_VIEW'), async (req, res) => {
  const [rows, L] = await Promise.all([
    prisma.productPosition.findMany({
      where: positionWhere(req),
      orderBy: [{ block: { sortOrder: 'asc' } }, { floor: { sortOrder: 'asc' } }, { area: { sortOrder: 'asc' } }, { code: 'asc' }],
      take: MAX_EXPORT_ROWS,
    }),
    lookups(req.ctx!.project.id),
  ]);
  await sendWorkbook(req, res, `vi-tri-${req.ctx!.project.code}-${stamp()}.xlsx`, [
    {
      name: 'Vị trí',
      title: 'Danh sách vị trí sản phẩm',
      note: await describeFilter(req, POSITION_LABELS),
      columns: [
        { header: 'Mã vị trí', key: 'code', width: 22 },
        { header: 'Block', key: 'block', width: 8 },
        { header: 'Tầng', key: 'floor', width: 8 },
        { header: 'Khu vực', key: 'area', width: 9 },
        { header: 'Trục', key: 'axis', width: 9 },
        { header: 'Mã SP', key: 'product', width: 8 },
        { header: 'Hạng mục', key: 'workItem', width: 18 },
        { header: 'Kích thước thiết kế', key: 'designSize', width: 16 },
        { header: 'Mặt bằng', key: 'site', width: 20, status: true },
        { header: 'Thi công', key: 'construction', width: 20, status: true },
        { header: 'Chất lượng', key: 'quality', width: 28, status: true },
        { header: 'Biên bản', key: 'sign', width: 18, status: true },
        { header: 'Tổng hợp', key: 'progress', width: 28, status: true },
        { header: 'Ghi chú', key: 'note', width: 28, wrap: true },
      ],
      rows: rows.map((p) => ({
        code: p.code,
        block: L.block.get(p.blockId),
        floor: L.floor.get(p.floorId),
        area: L.area.get(p.areaId),
        axis: p.axis,
        product: L.product.get(p.productTypeId)?.code,
        workItem: L.product.get(p.productTypeId)?.workItem,
        designSize: p.designSize,
        site: SITE[p.siteStatus],
        construction: CONSTRUCTION[p.constructionStatus],
        quality: QUALITY_LABEL[p.qualityStatus],
        sign: SIGN[p.signStatus],
        progress: PROGRESS_LABEL[progressOf(p)],
        note: p.note,
      })),
    },
  ], 'Xuất Excel danh sách vị trí');
});

reportsRouter.get('/exports/documents.xlsx', requirePerm('REPORT_VIEW'), async (req, res) => {
  const rows = await prisma.document.findMany({
    where: documentWhere(req),
    include: { type: true, workItem: true, owner: { select: { fullName: true } }, versions: { orderBy: { revisionIndex: 'desc' }, take: 1, include: { approvalCode: true } } },
    orderBy: { code: 'asc' },
    take: MAX_EXPORT_ROWS,
  });
  await sendWorkbook(req, res, `ho-so-${req.ctx!.project.code}-${stamp()}.xlsx`, [
    {
      name: 'Hồ sơ',
      title: 'Danh sách hồ sơ',
      note: await describeFilter(req, { status: DOC_STATUS_LABEL as Record<string, string> }),
      columns: [
        { header: 'Mã hồ sơ', key: 'code', width: 20 },
        { header: 'Tên hồ sơ', key: 'name', width: 40, wrap: true },
        { header: 'Loại', key: 'type', width: 26 },
        { header: 'Hạng mục', key: 'workItem', width: 16 },
        { header: 'Rev. mới nhất', key: 'rev', width: 10 },
        { header: 'Trạng thái rev. mới nhất', key: 'status', width: 18, status: true },
        { header: 'Rev. hiệu lực', key: 'current', width: 10 },
        { header: 'Mã duyệt bản hiệu lực', key: 'group', width: 22, status: true },
        { header: 'Ngày trình', key: 'submittedAt', width: 12 },
        { header: 'Ngày duyệt', key: 'approvedAt', width: 12 },
        { header: 'Ý kiến kèm theo', key: 'comments', width: 30, wrap: true },
        { header: 'Phụ trách', key: 'owner', width: 20 },
      ],
      rows: rows.map((x) => ({
        code: x.code,
        name: x.name,
        type: x.type.name,
        workItem: x.workItem?.name,
        rev: x.latestRevision,
        status: x.latestStatus ? DOC_STATUS_LABEL[x.latestStatus] : '',
        current: x.currentRevision,
        group: x.currentGroup ? GROUP[x.currentGroup] : '',
        submittedAt: d(x.versions[0]?.submittedAt),
        approvedAt: d(x.versions[0]?.approvedAt),
        comments: x.versions[0]?.approvalComments,
        owner: x.owner?.fullName,
      })),
    },
  ], 'Xuất Excel danh sách hồ sơ');
});

/** Phiếu vật liệu: một dòng cho mỗi dòng vật tư (đủ số lượng, mã lô, hướng xử lý). */
reportsRouter.get('/exports/material-inspections.xlsx', requirePerm('REPORT_VIEW'), async (req, res) => {
  const project = req.ctx!.project;
  const rows = await prisma.materialInspection.findMany({
    where: materialWhere(req),
    include: { supplier: true, block: true, lines: { include: { unit: true, materialType: true, dispositions: true }, orderBy: { sortOrder: 'asc' } } },
    orderBy: [{ inspectionDate: 'desc' }, { code: 'desc' }],
    take: MAX_EXPORT_ROWS,
  });
  const flat = rows.flatMap((m) =>
    m.lines.map((l) => ({
      code: m.code,
      minutesNo: m.minutesNo,
      date: d(m.inspectionDate),
      supplier: m.supplier?.name,
      block: m.block?.code,
      deliveryNoteNo: m.deliveryNoteNo,
      material: l.materialName,
      materialCode: l.materialCode,
      type: l.materialType?.name,
      spec: l.specification,
      unit: l.unit?.name,
      delivered: l.deliveredQty,
      passed: l.passedQty,
      failed: l.failedQty,
      lot: l.lotNo,
      result: LINE_RESULT_LABEL[l.result],
      dispositions: l.dispositions.filter((x) => x.status !== 'VOIDED').map((x) => `${DISPOSITION_LABEL[x.type]} ${x.quantity} (${x.status === 'CONFIRMED' ? 'đã xác nhận' : 'chờ xác nhận'})`).join('; '),
      lotUsable: lotUsability(l, m, project).status,
      inspection: INSPECTION_STATUS_LABEL[m.inspectionStatus],
      minutes: MINUTES[m.signStatus],
      supervisor: SUPERVISOR[m.approvalStatus],
    })),
  );
  await sendWorkbook(req, res, `vat-lieu-${project.code}-${stamp()}.xlsx`, [
    {
      name: 'Vật liệu',
      title: 'Nghiệm thu vật liệu đầu vào — chi tiết từng dòng vật tư',
      note: await describeFilter(req, { status: INSPECTION_STATUS_LABEL as Record<string, string> }),
      columns: [
        { header: 'Mã phiếu', key: 'code', width: 10 },
        { header: 'Số biên bản', key: 'minutesNo', width: 12 },
        { header: 'Ngày', key: 'date', width: 11 },
        { header: 'Nhà cung cấp', key: 'supplier', width: 26 },
        { header: 'Block', key: 'block', width: 7 },
        { header: 'Phiếu giao hàng', key: 'deliveryNoteNo', width: 14 },
        { header: 'Vật tư', key: 'material', width: 28 },
        { header: 'Mã vật tư', key: 'materialCode', width: 12 },
        { header: 'Loại', key: 'type', width: 18 },
        { header: 'Quy cách', key: 'spec', width: 22 },
        { header: 'ĐVT', key: 'unit', width: 6 },
        { header: 'SL giao', key: 'delivered', width: 9 },
        { header: 'Đạt', key: 'passed', width: 8 },
        { header: 'Không đạt', key: 'failed', width: 9 },
        { header: 'Mã lô', key: 'lot', width: 14 },
        { header: 'Kết quả dòng', key: 'result', width: 16, status: true },
        { header: 'Hướng xử lý', key: 'dispositions', width: 34, wrap: true },
        { header: 'Lô được dùng', key: 'lotUsable', width: 14, status: true },
        { header: 'Kiểm tra (phiếu)', key: 'inspection', width: 16, status: true },
        { header: 'Biên bản', key: 'minutes', width: 14, status: true },
        { header: 'Tư vấn', key: 'supervisor', width: 18, status: true },
      ],
      rows: flat,
    },
  ], 'Xuất Excel phiếu nghiệm thu vật liệu');
});

/** Phiếu lắp đặt: một dòng cho mỗi lần kiểm tra một vị trí. */
reportsRouter.get('/exports/installation-inspections.xlsx', requirePerm('REPORT_VIEW'), async (req, res) => {
  const rows = await prisma.installationInspection.findMany({
    where: installationWhere(req),
    include: { workItem: true, team: true, rounds: { include: { position: true, items: { select: { passed: true } } }, orderBy: [{ positionId: 'asc' }, { roundNo: 'asc' }] } },
    orderBy: [{ inspectionDate: 'desc' }, { code: 'desc' }],
    take: MAX_EXPORT_ROWS,
  });
  const flat = rows.flatMap((m) =>
    m.rounds.map((r) => ({
      code: m.code,
      minutesNo: m.minutesNo,
      stage: STAGE_LABEL[m.stage],
      workItem: m.workItem.name,
      team: m.team?.name,
      date: d(m.inspectionDate),
      position: r.position.code,
      round: r.kind === 'SUPERVISOR' ? `TVGS ${r.roundNo}` : `Lần ${r.roundNo}`,
      result: ROUND[r.result],
      failedItems: r.items.filter((i) => i.passed === false).length,
      concludedBy: r.concludedByName,
      concludedAt: d(r.concludedAt),
      note: r.note,
      fixNote: r.fixNote,
      quality: QUALITY_LABEL[r.position.qualityStatus],
      minutes: MINUTES[m.signStatus],
    })),
  );
  await sendWorkbook(req, res, `lap-dat-${req.ctx!.project.code}-${stamp()}.xlsx`, [
    {
      name: 'Lần kiểm tra',
      title: 'Nghiệm thu lắp đặt — từng lần kiểm tra',
      note: await describeFilter(req, { stage: STAGE_LABEL as Record<string, string>, result: ROUND }),
      columns: [
        { header: 'Mã phiếu', key: 'code', width: 10 },
        { header: 'Biên bản', key: 'minutesNo', width: 12, status: true },
        { header: 'Công đoạn', key: 'stage', width: 22 },
        { header: 'Hạng mục', key: 'workItem', width: 16 },
        { header: 'Đội thi công', key: 'team', width: 20 },
        { header: 'Ngày kiểm tra', key: 'date', width: 12 },
        { header: 'Vị trí', key: 'position', width: 22 },
        { header: 'Lần', key: 'round', width: 9 },
        { header: 'Kết quả', key: 'result', width: 12, status: true },
        { header: 'Số tiêu chí không đạt', key: 'failedItems', width: 10 },
        { header: 'Người kết luận', key: 'concludedBy', width: 18 },
        { header: 'Ngày kết luận', key: 'concludedAt', width: 12 },
        { header: 'Ghi chú', key: 'note', width: 26, wrap: true },
        { header: 'Khắc phục', key: 'fixNote', width: 26, wrap: true },
        { header: 'Chất lượng hiện tại', key: 'quality', width: 26, status: true },
        { header: 'Biên bản phiếu', key: 'minutes', width: 14, status: true },
      ],
      rows: flat,
    },
  ], 'Xuất Excel phiếu nghiệm thu lắp đặt');
});

reportsRouter.get('/exports/defects.xlsx', requirePerm('REPORT_VIEW'), async (req, res) => {
  const [rows, L] = await Promise.all([
    prisma.defect.findMany({
      where: defectWhere(req),
      include: { position: { select: { code: true, blockId: true, floorId: true, areaId: true, productTypeId: true } } },
      orderBy: [{ position: { block: { sortOrder: 'asc' } } }, { position: { floor: { sortOrder: 'asc' } } }, { code: 'asc' }],
      take: MAX_EXPORT_ROWS,
    }),
    lookups(req.ctx!.project.id),
  ]);
  await sendWorkbook(req, res, `loi-${req.ctx!.project.code}-${stamp()}.xlsx`, [
    {
      name: 'Lỗi',
      title: 'Danh sách lỗi và khắc phục',
      note: await describeFilter(req, { status: DEFECT_STATUS_LABEL as Record<string, string>, source: SOURCE_LABEL as Record<string, string> }),
      columns: [
        { header: 'Mã lỗi', key: 'code', width: 10 },
        { header: 'Vị trí', key: 'position', width: 22 },
        { header: 'Block', key: 'block', width: 7 },
        { header: 'Tầng', key: 'floor', width: 7 },
        { header: 'Khu vực', key: 'area', width: 8 },
        { header: 'Hạng mục', key: 'workItem', width: 16 },
        { header: 'Mô tả', key: 'description', width: 36, wrap: true },
        { header: 'Điểm lỗi', key: 'locationNote', width: 18 },
        { header: 'Loại', key: 'type', width: 24 },
        { header: 'Mức độ', key: 'severity', width: 12, status: true },
        { header: 'Nguồn', key: 'source', width: 16 },
        { header: 'Trạng thái', key: 'status', width: 16, status: true },
        { header: 'Phát hiện', key: 'detectedAt', width: 11 },
        { header: 'Hạn', key: 'dueDate', width: 11 },
        { header: 'Quá hạn', key: 'overdue', width: 8, status: true },
        { header: 'Đơn vị chịu trách nhiệm', key: 'responsible', width: 22 },
        { header: 'Người xử lý', key: 'assignee', width: 18 },
        { header: 'Biện pháp khắc phục', key: 'fixMeasure', width: 26, wrap: true },
        { header: 'Số lần khắc phục lại', key: 'fixCount', width: 9 },
        { header: 'Chặn trình TVGS', key: 'blocks', width: 9, status: true },
      ],
      rows: rows.map((x) => ({
        code: x.code,
        position: x.position.code,
        block: L.block.get(x.position.blockId),
        floor: L.floor.get(x.position.floorId),
        area: L.area.get(x.position.areaId),
        workItem: L.product.get(x.position.productTypeId)?.workItem,
        description: x.description,
        locationNote: x.locationNote,
        type: x.typeId ? L.category.get(x.typeId)?.name : null,
        severity: L.category.get(x.severityId)?.name,
        source: SOURCE_LABEL[x.source],
        status: DEFECT_STATUS_LABEL[x.status],
        detectedAt: d(x.detectedAt),
        dueDate: d(x.dueDate),
        overdue: isOverdue(x) ? 'Có' : '',
        responsible: (x.responsibleOrgId && L.org.get(x.responsibleOrgId)) || x.responsibleText,
        assignee: x.assigneeId ? L.user.get(x.assigneeId) : null,
        fixMeasure: x.fixMeasure,
        fixCount: x.fixCount,
        blocks: x.blocksSubmission ? 'Có' : '',
      })),
    },
  ], 'Xuất Excel danh sách lỗi');
});

/** Báo cáo truy xuất lô vật tư (mã lô trên phiếu vật liệu) — giai đoạn sau sẽ thêm vị trí đã lắp. */
reportsRouter.get('/exports/material-lots.xlsx', requirePerm('REPORT_VIEW'), async (req, res) => {
  const project = req.ctx!.project;
  const lines = await prisma.materialInspectionLine.findMany({
    where: { projectId: project.id, lotNo: { not: null }, inspection: { voidedAt: null } },
    include: { dispositions: true, unit: true, inspection: { include: { supplier: true } } },
    orderBy: [{ lotNo: 'asc' }],
    take: MAX_EXPORT_ROWS,
  });
  await sendWorkbook(req, res, `lo-vat-tu-${project.code}-${stamp()}.xlsx`, [
    {
      name: 'Lô vật tư',
      title: 'Truy xuất lô vật tư',
      note: `${await describeFilter(req)} — truy xuất lô đến từng vị trí lắp thuộc giai đoạn sau`,
      columns: [
        { header: 'Mã lô', key: 'lot', width: 16 },
        { header: 'Vật tư', key: 'material', width: 28 },
        { header: 'Mã vật tư', key: 'code', width: 12 },
        { header: 'Nhà cung cấp', key: 'supplier', width: 26 },
        { header: 'Phiếu', key: 'inspection', width: 10 },
        { header: 'Ngày', key: 'date', width: 11 },
        { header: 'ĐVT', key: 'unit', width: 6 },
        { header: 'Đạt', key: 'passed', width: 8 },
        { header: 'Cách ly', key: 'quarantined', width: 8 },
        { header: 'Có điều kiện', key: 'conditional', width: 10 },
        { header: 'Được phép sử dụng', key: 'usable', width: 18, status: true },
        { header: 'Lý do chưa dùng được', key: 'reasons', width: 40, wrap: true },
      ],
      rows: lines.map((l) => {
        const u = lotUsability(l, l.inspection, project);
        return { lot: l.lotNo, material: l.materialName, code: l.materialCode, supplier: l.inspection.supplier?.name, inspection: l.inspection.code, date: d(l.inspection.inspectionDate), unit: l.unit?.name, passed: u.usableQty, quarantined: u.quarantinedQty, conditional: u.conditionalQty, usable: LOT_USABLE[u.status] ?? u.status, reasons: u.reasons.join('; ') };
      }),
    },
  ], 'Xuất Excel truy xuất lô vật tư');
});

/** Báo cáo tổng hợp theo Block và tầng (mục 11): tiến độ, chất lượng, lỗi mở. */
reportsRouter.get('/exports/summary.xlsx', requirePerm('REPORT_VIEW'), async (req, res) => {
  const project = req.ctx!.project;
  const f = parseReportFilter(req.query as Record<string, unknown>);
  const [positions, defects] = await Promise.all([
    prisma.productPosition.findMany({ where: positionScope(project.id, f), select: { siteStatus: true, constructionStatus: true, qualityStatus: true, signStatus: true, block: { select: { code: true, sortOrder: true } }, floor: { select: { code: true, sortOrder: true } } } }),
    prisma.defect.findMany({ where: { projectId: project.id, voidedAt: null, position: positionScope(project.id, f) }, select: { status: true, dueDate: true, voidedAt: true, severity: { select: { code: true } }, position: { select: { block: { select: { code: true } }, floor: { select: { code: true } } } } } }),
  ]);
  type Row = Record<string, string | number>;
  const rows = new Map<string, Row & { _b: number; _f: number }>();
  for (const p of positions) {
    const key = `${p.block.code}|${p.floor.code}`;
    const r = rows.get(key) ?? { block: p.block.code, floor: p.floor.code, total: 0, ...Object.fromEntries(PROGRESS_KEYS.map((k) => [k, 0])), openDefects: 0, overdue: 0, critical: 0, _b: p.block.sortOrder, _f: p.floor.sortOrder };
    r.total = (r.total as number) + 1;
    const k = progressOf(p);
    r[k] = (r[k] as number) + 1;
    rows.set(key, r);
  }
  for (const x of defects) {
    const r = rows.get(`${x.position.block.code}|${x.position.floor.code}`);
    if (!r || !OPEN_STATUSES.includes(x.status)) continue;
    r.openDefects = (r.openDefects as number) + 1;
    if (isOverdue(x)) r.overdue = (r.overdue as number) + 1;
    if (x.severity.code === 'CRITICAL') r.critical = (r.critical as number) + 1;
  }
  const sorted = [...rows.values()].sort((a, b) => a._b - b._b || a._f - b._f).map((r) => ({ ...r, rate: r.total ? Math.round(((r.COMPLETED as number) / (r.total as number)) * 1000) / 10 : 0 }));
  await sendWorkbook(req, res, `bao-cao-tong-hop-${project.code}-${stamp()}.xlsx`, [
    {
      name: 'Theo Block - tầng',
      title: 'Báo cáo tổng hợp tiến độ và chất lượng theo Block – tầng',
      note: await describeFilter(req, POSITION_LABELS),
      columns: [
        { header: 'Block', key: 'block', width: 8 },
        { header: 'Tầng', key: 'floor', width: 8 },
        { header: 'Tổng vị trí', key: 'total', width: 10, sum: true },
        ...PROGRESS_KEYS.map((k) => ({ header: PROGRESS_LABEL[k], key: k, width: 14, sum: true })),
        { header: '% Hoàn thành', key: 'rate', width: 11, numFmt: '0.0"%"' },
        { header: 'Lỗi đang mở', key: 'openDefects', width: 10, sum: true },
        { header: 'Lỗi quá hạn', key: 'overdue', width: 10, sum: true },
        { header: 'Nghiêm trọng mở', key: 'critical', width: 12, sum: true },
      ],
      rows: sorted,
    },
  ], 'Xuất báo cáo tổng hợp theo Block và tầng');
});

// ═════════════════════ Bộ lọc đã lưu ═════════════════════

const PAGES = ['positions', 'documents', 'materials', 'installation', 'defects', 'dashboard'] as const;

reportsRouter.get('/saved-filters', async (req, res) => {
  const page = z.enum(PAGES).parse(q(req, 'page'));
  const items = await prisma.savedFilter.findMany({ where: { userId: req.user!.id, projectId: req.ctx!.project.id, page }, orderBy: { name: 'asc' } });
  res.json({ items });
});

reportsRouter.post('/saved-filters', async (req, res) => {
  const body = z.object({ page: z.enum(PAGES), name: z.string().trim().min(1, 'Đặt tên bộ lọc').max(60), query: z.string().max(2000) }).parse(req.body);
  if (!body.query.trim()) throw badRequest('Bộ lọc đang trống');
  const item = await prisma.savedFilter.upsert({
    where: { userId_projectId_page_name: { userId: req.user!.id, projectId: req.ctx!.project.id, page: body.page, name: body.name } },
    update: { query: body.query },
    create: { ...body, userId: req.user!.id, projectId: req.ctx!.project.id },
  });
  res.status(201).json(item);
});

reportsRouter.delete('/saved-filters/:id', async (req, res) => {
  await prisma.savedFilter.deleteMany({ where: { id: param(req, 'id'), userId: req.user!.id } });
  res.json({ ok: true });
});
