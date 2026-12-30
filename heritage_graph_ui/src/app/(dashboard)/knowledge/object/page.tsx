import { GenericDataTable, objectTableConfig } from '@/components/generic-data-table';
import { KnowledgeListPage } from '@/components/knowledge/knowledge-list-page';

export default function ObjectKnowledgePage() {
  return (
    <KnowledgeListPage domain="object">
      <GenericDataTable config={objectTableConfig} />
    </KnowledgeListPage>
  );
}
