import { GenericDataTable, manuscriptTableConfig } from '@/components/generic-data-table';
import { KnowledgeListPage } from '@/components/knowledge/knowledge-list-page';

export default function ManuscriptKnowledgePage() {
  return (
    <KnowledgeListPage domain="manuscript">
      <GenericDataTable config={manuscriptTableConfig} />
    </KnowledgeListPage>
  );
}
