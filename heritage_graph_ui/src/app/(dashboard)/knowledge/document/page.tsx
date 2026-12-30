import { GenericDataTable, documentTableConfig } from '@/components/generic-data-table';
import { KnowledgeListPage } from '@/components/knowledge/knowledge-list-page';

export default function DocumentKnowledgePage() {
  return (
    <KnowledgeListPage domain="document">
      <GenericDataTable config={documentTableConfig} />
    </KnowledgeListPage>
  );
}
