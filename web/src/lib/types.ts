export interface User {
  id: string;
  fullName: string;
  email: string;
  isAdmin: boolean;
}

export interface Org {
  id: string;
  name: string;
  type: string;
  note?: string | null;
  active: boolean;
}

export interface Project {
  id: string;
  code: string;
  name: string;
  status: string;
  startDate?: string | null;
  endDate?: string | null;
  investorId?: string | null;
  generalContractorId?: string | null;
  facadeContractorId?: string | null;
  supervisorId?: string | null;
  investor?: { id: string; name: string } | null;
  generalContractor?: { id: string; name: string } | null;
  facadeContractor?: { id: string; name: string } | null;
  supervisor?: { id: string; name: string } | null;
  standards?: string | null;
  signWaitDays?: number | null;
  approvalWaitDays?: number | null;
  defectDueDays?: Record<string, number> | null;
  positionCodeRule: string;
  members?: { role: string; isLead: boolean }[];
  _count?: { positions: number; blocks: number };
}

export type Grant = boolean | 'own' | 'lead';
export type Permissions = Record<string, Grant>;

export interface Category {
  id: string;
  type: string;
  code: string;
  name: string;
  groupName?: string | null;
  sortOrder: number;
  active: boolean;
}

export interface AreaNode {
  id: string;
  code: string;
  name: string;
  axis?: string | null;
  floorId: string;
  positionCount: number;
}
export interface FloorNode {
  id: string;
  code: string;
  name: string;
  sortOrder: number;
  blockId: string;
  areas: AreaNode[];
  positionCount: number;
}
export interface BlockNode {
  id: string;
  code: string;
  name: string;
  sortOrder: number;
  floors: FloorNode[];
  positionCount: number;
}

export interface ProductType {
  id: string;
  code: string;
  description?: string | null;
  workItem: { id: string; code: string; name: string };
  _count?: { positions: number };
}

export interface Position {
  id: string;
  code: string;
  axis?: string | null;
  seq?: number | null;
  designSize?: string | null;
  drawingRef?: string | null;
  note?: string | null;
  siteStatus: string;
  constructionStatus: string;
  qualityStatus: string;
  signStatus: string;
  createdById?: string | null;
  createdAt: string;
  updatedAt: string;
  block: { id: string; code: string; name: string };
  floor: { id: string; code: string; name: string };
  area: { id: string; code: string; name: string };
  productType: { id: string; code: string; workItem: { id: string; code: string; name: string } };
  import?: { id: string; fileName: string; createdAt: string } | null;
}

export interface HistoryItem {
  id: string;
  field: string;
  fromStatus?: string | null;
  toStatus: string;
  userName?: string | null;
  role?: string | null;
  note?: string | null;
  isCorrection: boolean;
  createdAt: string;
}

export interface Attachment {
  id: string;
  kind: string;
  fileName: string;
  mimeType: string;
  size: number;
  takenAt?: string | null;
  gpsLat?: number | null;
  gpsLng?: number | null;
  createdAt: string;
  createdById?: string | null;
}

export interface ActivityLog {
  id: string;
  userName?: string | null;
  role?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  summary?: string | null;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
  createdAt: string;
  project?: { code: string } | null;
}

export interface ApprovalCode {
  id: string;
  code: string;
  description: string;
  group: 'APPROVED' | 'APPROVED_WITH_COMMENTS' | 'REJECTED';
  sortOrder: number;
  active: boolean;
}

export interface DocumentVersion {
  id: string;
  documentId: string;
  revision: string;
  revisionIndex: number;
  status: string;
  statusAt: string;
  responsibleName?: string | null;
  statusNote?: string | null;
  signedAt?: string | null;
  signerName?: string | null;
  signerRole?: string | null;
  submittedAt?: string | null;
  submittedTo?: string | null;
  submittedByName?: string | null;
  submittedVersion?: string | null;
  transmittalNo?: string | null;
  responseStatus?: string | null;
  approvalCode?: { id: string; code: string; description: string; group: string } | null;
  approvalGroup?: string | null;
  approvedAt?: string | null;
  approverName?: string | null;
  approvalComments?: string | null;
  rejectedAt?: string | null;
  rejectedByName?: string | null;
  rejectionNote?: string | null;
  supersededById?: string | null;
  supersededAt?: string | null;
  voidedAt?: string | null;
  voidReason?: string | null;
  statusBeforeVoid?: string | null;
  createdAt: string;
  createdById?: string | null;
}

export interface DocScope {
  id?: string;
  productTypeId?: string | null;
  materialTypeId?: string | null;
  materialCode?: string | null;
  supplierId?: string | null;
  productType?: { id: string; code: string } | null;
  materialType?: { id: string; name: string } | null;
  supplier?: { id: string; name: string } | null;
}

export interface DocumentItem {
  id: string;
  code: string;
  name: string;
  type: { id: string; code: string; name: string };
  workItem?: { id: string; code: string; name: string } | null;
  blockIds: string[];
  blocks?: { id: string; code: string }[];
  owner?: { id: string; fullName: string } | null;
  note?: string | null;
  currentVersionId?: string | null;
  currentRevision?: string | null;
  currentGroup?: string | null;
  latestRevision?: string | null;
  latestStatus?: string | null;
  latestStatusAt?: string | null;
  latestGroup?: string | null;
  overdue?: 'SIGN' | 'APPROVAL' | null;
  scopes: DocScope[];
  versions?: DocumentVersion[];
  createdById?: string | null;
  updatedAt: string;
}

export interface Signature {
  id: string;
  entityId: string;
  signerName: string;
  organization?: string | null;
  signRole: string;
  signedAt: string;
  method: string;
  attachmentId?: string | null;
  recordedById?: string | null;
  note?: string | null;
  voidedAt?: string | null;
  voidReason?: string | null;
}

export interface DocReference {
  id: string;
  entityType: string;
  entityId: string;
  entityLabel?: string | null;
  documentVersionId: string;
  isOpen: boolean;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  type: string;
  message: string;
  link?: string | null;
  readAt?: string | null;
  createdAt: string;
  project?: { code: string } | null;
}
