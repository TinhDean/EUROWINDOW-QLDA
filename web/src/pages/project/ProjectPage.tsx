import { useSearchParams } from 'react-router-dom';
import { useProject } from '../../lib/project';
import { PageHeader, StatusBadge, Tabs } from '../../components/ui';
import { PROJECT_STATUS } from '../../lib/labels';
import { InfoTab } from './InfoTab';
import { StructureTab } from './StructureTab';
import { ProductTypesTab } from './ProductTypesTab';
import { PositionsTab } from './PositionsTab';
import { ImportTab } from './ImportTab';
import { MembersTab } from './MembersTab';

type TabKey = 'info' | 'structure' | 'product-types' | 'positions' | 'import' | 'members';

export function ProjectPage() {
  const { project } = useProject();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as TabKey) ?? 'positions';

  const tabs: { key: TabKey; label: string }[] = [
    { key: 'positions', label: 'Vị trí sản phẩm' },
    { key: 'structure', label: 'Cấu trúc' },
    { key: 'product-types', label: 'Mã sản phẩm' },
    { key: 'import', label: 'Thêm hàng loạt' },
    { key: 'info', label: 'Thông tin dự án' },
    { key: 'members', label: 'Thành viên & phân quyền' },
  ];

  return (
    <div>
      <PageHeader
        title={`${project!.code} — ${project!.name}`}
        subtitle={<StatusBadge map={PROJECT_STATUS} value={project!.status} />}
      />
      <Tabs tabs={tabs} value={tab} onChange={(k) => setParams({ tab: k })} />
      {tab === 'info' && <InfoTab />}
      {tab === 'structure' && <StructureTab />}
      {tab === 'product-types' && <ProductTypesTab />}
      {tab === 'positions' && <PositionsTab />}
      {tab === 'import' && <ImportTab />}
      {tab === 'members' && <MembersTab />}
    </div>
  );
}
