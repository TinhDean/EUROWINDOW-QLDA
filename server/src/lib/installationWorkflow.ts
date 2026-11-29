import type { ChecklistResultType, ConstructionStatus, InstallationStage, PositionSignStatus, QualityStatus } from '@prisma/client';
import type { MissingCondition } from './errors.js';

/**
 * Nghiệp vụ nghiệm thu lắp đặt (mục 6). Nguyên tắc:
 *  - Không có dung sai mặc định: tiêu chí chỉ có giá trị yêu cầu/dung sai khi người cấu hình nhập từ tài liệu dự án,
 *    và mỗi tiêu chí phải có nguồn (hồ sơ đã ký duyệt + điều mục).
 *  - Có dung sai → hệ thống chỉ GỢI Ý Đạt/Không đạt; người kiểm tra vẫn phải xác nhận.
 *  - Mỗi lần kiểm tra là một bản ghi riêng; kiểm tra lại không ghi đè lần trước.
 *  - Ba nhóm trạng thái của vị trí (thi công / chất lượng / ký biên bản) tách biệt;
 *    hệ thống không tự chuyển sang trạng thái Đạt nào — chỉ chuyển theo kết luận của người kiểm tra.
 */

export const STAGE_LABEL: Record<InstallationStage, string> = {
  SITE_CHECK: 'Kiểm tra mặt bằng',
  FRAME: 'Lắp đặt khung',
  FINISH: 'Hoàn thiện',
  INTERNAL: 'Nghiệm thu nội bộ',
  SUPERVISOR: 'Nghiệm thu tư vấn giám sát',
};

export const QUALITY_LABEL: Record<QualityStatus, string> = {
  NOT_INSPECTED: 'Chưa kiểm tra',
  AWAITING_INTERNAL: 'Chờ nghiệm thu nội bộ',
  FAILED_NEEDS_FIX: 'Không đạt - cần khắc phục',
  FIXED_AWAITING_RECHECK: 'Đã khắc phục - chờ kiểm tra lại',
  INTERNAL_PASSED: 'Đạt nghiệm thu nội bộ',
  SUBMITTED_TO_SUPERVISOR: 'Đã trình tư vấn giám sát',
  SUPERVISOR_REQUESTED_FIX: 'Tư vấn yêu cầu khắc phục',
  SUPERVISOR_PASSED: 'Đạt nghiệm thu tư vấn giám sát',
};

/** Loại hồ sơ được làm nguồn tiêu chí: bản vẽ, biện pháp thi công, chỉ dẫn kỹ thuật, tiêu chuẩn. */
export const CRITERIA_SOURCE_TYPES = ['SD', 'MS', 'SPEC', 'STD'];
export const DRAWING_TYPES = ['SD'];
export const METHOD_TYPES = ['MS'];

/** Công đoạn bắt buộc có bản vẽ tham chiếu đã duyệt. */
export const STAGES_REQUIRING_DRAWING: InstallationStage[] = ['FRAME', 'FINISH', 'INTERNAL'];
/** Công đoạn bắt buộc có checklist mẫu (nghiệm thu tư vấn: checklist không bắt buộc). */
export const STAGES_REQUIRING_TEMPLATE: InstallationStage[] = ['SITE_CHECK', 'FRAME', 'FINISH', 'INTERNAL'];

export const DEFAULT_SIGN_ROLES: Record<string, string[]> = {
  installation_internal: ['PREPARED', 'CHECKED'],
  installation_supervisor: ['PREPARED', 'SUPERVISOR'],
};

export const minutesTypeFor = (stage: InstallationStage) => (stage === 'SUPERVISOR' ? 'installation_supervisor' : 'installation_internal');

export function signRolesFor(project: { requiredSignRoles: unknown }, stage: InstallationStage): string[] {
  const key = minutesTypeFor(stage);
  const cfg = (project.requiredSignRoles ?? {}) as Record<string, string[]>;
  return Array.isArray(cfg[key]) && cfg[key].length ? cfg[key] : DEFAULT_SIGN_ROLES[key];
}

// ───────── Checklist mẫu ─────────

export interface TemplateItemInput {
  name: string;
  resultType: ChecklistResultType;
  unit?: string | null;
  requiredValue?: number | null;
  toleranceMinus?: number | null;
  tolerancePlus?: number | null;
  sourceVersionId?: string | null;
  sourceClause?: string | null;
}

/** Kiểm tra một tiêu chí khi cấu hình: bắt buộc nguồn; dung sai (nếu nhập) phải đi cùng giá trị yêu cầu. */
export function validateTemplateItem(it: TemplateItemInput, index: number): MissingCondition[] {
  const m: MissingCondition[] = [];
  const at = `Tiêu chí ${index + 1}${it.name ? ` "${it.name}"` : ''}`;
  if (!it.name?.trim()) m.push({ code: `name:${index}`, message: `${at}: nhập tên tiêu chí` });
  if (!it.sourceVersionId) m.push({ code: `source:${index}`, message: `${at}: chọn hồ sơ nguồn đã ký duyệt (bản vẽ, chỉ dẫn kỹ thuật, biện pháp, tiêu chuẩn)` });
  if (!it.sourceClause?.trim()) m.push({ code: `clause:${index}`, message: `${at}: nhập điều, mục cụ thể của nguồn` });
  const hasTol = it.toleranceMinus != null || it.tolerancePlus != null;
  if (hasTol && it.requiredValue == null) m.push({ code: `required:${index}`, message: `${at}: có dung sai thì phải có giá trị yêu cầu` });
  if ((it.toleranceMinus ?? 0) < 0 || (it.tolerancePlus ?? 0) < 0) m.push({ code: `tol:${index}`, message: `${at}: dung sai nhập dạng số không âm` });
  if (it.resultType === 'PASS_FAIL' && (it.requiredValue != null || hasTol)) {
    m.push({ code: `type:${index}`, message: `${at}: tiêu chí Đạt/Không đạt không có giá trị đo — chọn kiểu "Giá trị đo" hoặc "Cả hai"` });
  }
  return m;
}

/**
 * Gợi ý Đạt/Không đạt từ giá trị đo — CHỈ khi người cấu hình đã nhập giá trị yêu cầu và dung sai.
 * Trả về null nếu không đủ dữ liệu để gợi ý.
 */
export function suggestFromMeasurement(
  t: { resultType: ChecklistResultType; requiredValue: number | null; toleranceMinus: number | null; tolerancePlus: number | null },
  measured: number | null | undefined,
): boolean | null {
  if (t.resultType === 'PASS_FAIL' || measured == null || t.requiredValue == null) return null;
  if (t.toleranceMinus == null && t.tolerancePlus == null) return null;
  const lo = t.requiredValue - (t.toleranceMinus ?? 0);
  const hi = t.requiredValue + (t.tolerancePlus ?? 0);
  return measured >= lo - 1e-9 && measured <= hi + 1e-9;
}

// ───────── Kết luận một lần kiểm tra ─────────

export interface RoundItemState {
  id: string;
  name: string;
  resultType: ChecklistResultType;
  mustPass: boolean;
  photoRequired: boolean;
  measuredValue: number | null;
  passed: boolean | null;
  note: string | null;
  photoCount: number;
}

export function missingForRoundConclusion(
  result: 'PASS' | 'FAIL',
  items: RoundItemState[],
  ctx: { confirmed: boolean; drawingValid: boolean | null; note?: string | null; link?: string; drawingLink?: string },
): MissingCondition[] {
  const m: MissingCondition[] = [];
  const link = ctx.link;
  if (!ctx.confirmed) m.push({ code: 'confirm', message: 'Người kiểm tra phải xác nhận kết luận (hệ thống không tự kết luận)', link });
  const unfilled = items.filter((i) => i.passed === null || ((i.resultType === 'MEASURE' || i.resultType === 'BOTH') && i.measuredValue === null));
  if (result === 'PASS') {
    if (unfilled.length) m.push({ code: 'checklistIncomplete', message: `Checklist chưa đủ: ${unfilled.map((i) => i.name).join(', ')}`, link });
    const failedMust = items.filter((i) => i.mustPass && i.passed === false);
    if (failedMust.length) m.push({ code: 'mustPassFailed', message: `Tiêu chí bắt buộc đạt đang Không đạt: ${failedMust.map((i) => i.name).join(', ')}`, link });
    const noPhoto = items.filter((i) => i.photoRequired && i.photoCount === 0);
    if (noPhoto.length) m.push({ code: 'photoMissing', message: `Thiếu ảnh bắt buộc: ${noPhoto.map((i) => i.name).join(', ')}`, link });
    if (ctx.drawingValid === false) m.push({ code: 'drawingOutdated', message: 'Bản vẽ tham chiếu không còn hiệu lực (đã thay thế hoặc huỷ) — cập nhật revision hiện hành', link: ctx.drawingLink ?? link });
  } else {
    // "Không đạt" cần ghi nhận được ít nhất một nội dung không đạt (giai đoạn 5 chuyển thành lỗi)
    const failed = items.filter((i) => i.passed === false);
    if (failed.length === 0 && !ctx.note?.trim()) m.push({ code: 'noFinding', message: 'Ghi nhận ít nhất một tiêu chí Không đạt hoặc nội dung không đạt', link });
    const failedNoNote = failed.filter((i) => !i.note?.trim());
    if (failedNoNote.length) m.push({ code: 'failedNoNote', message: `Mô tả nội dung không đạt: ${failedNoNote.map((i) => i.name).join(', ')}`, link });
  }
  return m;
}

// ───────── Điều kiện đưa vị trí vào phiếu theo công đoạn ─────────

export function eligibilityForStage(
  stage: InstallationStage,
  p: { code: string; constructionStatus: ConstructionStatus; qualityStatus: QualityStatus; signStatus: PositionSignStatus },
): string | null {
  switch (stage) {
    case 'SITE_CHECK':
      return p.constructionStatus === 'INSTALLED' ? `${p.code}: đã lắp đặt, không còn kiểm tra mặt bằng` : null;
    case 'FRAME':
    case 'FINISH':
      return ['IN_PROGRESS', 'INSTALLED'].includes(p.constructionStatus) ? null : `${p.code}: chưa thi công (trạng thái thi công phải là Đang thi công / Đã lắp đặt)`;
    case 'INTERNAL':
      return p.qualityStatus === 'AWAITING_INTERNAL' ? null : `${p.code}: chưa ở trạng thái Chờ nghiệm thu nội bộ (hiện: ${QUALITY_LABEL[p.qualityStatus]})`;
    case 'SUPERVISOR':
      if (p.qualityStatus !== 'INTERNAL_PASSED') return `${p.code}: chưa Đạt nghiệm thu nội bộ (hiện: ${QUALITY_LABEL[p.qualityStatus]})`;
      if (!['SIGNED_INTERNAL', 'SIGNED_ALL'].includes(p.signStatus)) return `${p.code}: biên bản nội bộ chưa ký`;
      return null;
  }
}

/** Trình tư vấn (mục 6.8: Đạt nghiệm thu nội bộ → Đã trình tư vấn giám sát). */
export function missingForSubmit(
  p: { code: string; qualityStatus: QualityStatus; signStatus: PositionSignStatus; workItemCode: string },
  ctx: { fieldTestWorkItems: string[]; fieldTestCount: number; submittedAt: Date | null; link?: string },
): MissingCondition[] {
  const m: MissingCondition[] = [];
  if (p.qualityStatus !== 'INTERNAL_PASSED') m.push({ code: `quality:${p.code}`, message: `${p.code}: chưa Đạt nghiệm thu nội bộ`, link: ctx.link });
  if (!['SIGNED_INTERNAL', 'SIGNED_ALL'].includes(p.signStatus)) m.push({ code: `sign:${p.code}`, message: `${p.code}: biên bản nội bộ chưa ký`, link: ctx.link });
  if (ctx.fieldTestWorkItems.includes(p.workItemCode) && ctx.fieldTestCount === 0) {
    m.push({ code: `fieldTest:${p.code}`, message: `${p.code}: dự án yêu cầu biên bản thử nghiệm hiện trường cho hạng mục này — đính kèm tại trang vị trí`, link: ctx.link });
  }
  if (!ctx.submittedAt) m.push({ code: 'submittedAt', message: 'Nhập ngày trình tư vấn' });
  return m;
}

/** Hoàn thành: thi công Đã lắp đặt + chất lượng Đạt nghiệm thu TVGS + biên bản Đã ký đủ các bên (mục 6.7). */
export const isCompleted = (p: { constructionStatus: ConstructionStatus; qualityStatus: QualityStatus; signStatus: PositionSignStatus }) =>
  p.constructionStatus === 'INSTALLED' && p.qualityStatus === 'SUPERVISOR_PASSED' && p.signStatus === 'SIGNED_ALL';

/** Thứ bậc trạng thái ký của vị trí — chỉ nâng lên, không hạ (trừ sửa nhầm). */
export const SIGN_RANK: Record<PositionSignStatus, number> = { NOT_CREATED: 0, CREATED_UNSIGNED: 1, SIGNED_INTERNAL: 2, SIGNED_ALL: 3 };
