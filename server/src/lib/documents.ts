import type { Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { blocked } from './errors.js';

type Tx = Prisma.TransactionClient | typeof prisma;

/** Bảng mã duyệt mặc định; quản trị dự án sửa theo ký hiệu của tư vấn. */
export const DEFAULT_APPROVAL_CODES = [
  { code: 'A', description: 'Duyệt', group: 'APPROVED' as const, sortOrder: 1 },
  { code: 'B', description: 'Duyệt kèm ý kiến', group: 'APPROVED_WITH_COMMENTS' as const, sortOrder: 2 },
  { code: 'C', description: 'Không duyệt', group: 'REJECTED' as const, sortOrder: 3 },
];

export async function ensureApprovalCodes(projectId: string, tx: Tx = prisma) {
  const count = await tx.approvalCode.count({ where: { projectId } });
  if (count === 0) {
    await tx.approvalCode.createMany({ data: DEFAULT_APPROVAL_CODES.map((c) => ({ ...c, projectId })), skipDuplicates: true });
  }
}

/** Vai trò ký (mục 9.4). */
export const SIGN_ROLES: Record<string, string> = {
  PREPARED: 'Lập',
  CHECKED: 'Kiểm tra',
  APPROVED: 'Phê duyệt',
  SUPPLIER_REP: 'Đại diện nhà cung cấp',
  SUPERVISOR: 'Tư vấn giám sát',
  INVESTOR: 'Chủ đầu tư',
  CONTRACTOR: 'Đại diện nhà thầu',
  OTHER: 'Khác',
};

/** Cập nhật các trường phi chuẩn hoá của Document theo revision mới nhất. */
export async function syncDocument(tx: Tx, documentId: string) {
  const latest = await tx.documentVersion.findFirst({ where: { documentId }, orderBy: { revisionIndex: 'desc' } });
  const current = await tx.documentVersion.findFirst({ where: { documentId, status: 'APPROVED' }, orderBy: { revisionIndex: 'desc' } });
  await tx.document.update({
    where: { id: documentId },
    data: {
      latestVersionId: latest?.id ?? null,
      latestRevision: latest?.revision ?? null,
      latestStatus: latest?.status ?? null,
      latestStatusAt: latest?.statusAt ?? null,
      latestGroup: latest?.approvalGroup ?? null,
      currentVersionId: current?.id ?? null,
      currentRevision: current?.revision ?? null,
      currentGroup: current?.approvalGroup ?? null,
    },
  });
}

/**
 * Nguyên tắc 1.2.4: phiếu nghiệm thu chỉ tham chiếu revision Đã ký duyệt (mã A hoặc B),
 * thuộc đúng loại hồ sơ cho phép. Trả về thông tin để ghim cố định revision.
 */
export async function assertReferenceableVersion(projectId: string, versionId: string, allowedTypeCodes?: string[]) {
  const v = await prisma.documentVersion.findFirst({
    where: { id: versionId, projectId },
    include: { document: { include: { type: true } }, approvalCode: true },
  });
  if (!v) throw blocked('Không tìm thấy revision hồ sơ', [{ code: 'versionNotFound', message: 'Revision không thuộc dự án' }]);
  const link = `/documents/${v.documentId}`;
  if (v.document.voidedAt) throw blocked('Hồ sơ đã bị huỷ', [{ code: 'documentVoided', message: `Hồ sơ ${v.document.code} đã bị huỷ`, link }]);
  if (allowedTypeCodes?.length && !allowedTypeCodes.includes(v.document.type.code)) {
    throw blocked('Loại hồ sơ không được phép tham chiếu', [
      { code: 'documentType', message: `Hồ sơ ${v.document.code} thuộc loại "${v.document.type.name}", không phù hợp cho phiếu này`, link },
    ]);
  }
  if (v.status === 'SUPERSEDED') {
    throw blocked('Revision đã thay thế', [{ code: 'superseded', message: `${v.document.code} Rev.${v.revision} đã thay thế, không dùng cho thi công`, link }]);
  }
  if (v.status !== 'APPROVED' || (v.approvalGroup !== 'APPROVED' && v.approvalGroup !== 'APPROVED_WITH_COMMENTS')) {
    throw blocked('Hồ sơ chưa được ký duyệt', [
      { code: 'notApproved', message: `${v.document.code} Rev.${v.revision} chưa ở trạng thái Đã ký duyệt (mã A hoặc B)`, link },
    ]);
  }
  return {
    documentVersionId: v.id,
    documentCode: v.document.code,
    documentName: v.document.name,
    revision: v.revision,
    approvalGroup: v.approvalGroup,
    approvalCode: v.approvalCode?.code ?? null,
    approvalComments: v.approvalComments,
  };
}

/** Gửi thông báo cho danh sách người dùng (bỏ trùng, bỏ null). */
export async function notify(
  tx: Tx,
  userIds: (string | null | undefined)[],
  data: { projectId: string; type: string; message: string; entityType?: string; entityId?: string; link?: string },
) {
  const ids = [...new Set(userIds.filter(Boolean))] as string[];
  if (ids.length === 0) return;
  await tx.notification.createMany({ data: ids.map((userId) => ({ userId, ...data })) });
}
