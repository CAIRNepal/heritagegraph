import { GenericDataTable, manuscriptTableConfig } from '@/components/generic-data-table';
import { KnowledgeListPage } from '@/components/knowledge/knowledge-list-page';

export default function ManuscriptKnowledgePage() {
  return (
    <KnowledgeListPage domain="manuscript">
      <div className="hg-iast">
        <GenericDataTable config={manuscriptTableConfig} />
      </div>
    </KnowledgeListPage>
  );
}
