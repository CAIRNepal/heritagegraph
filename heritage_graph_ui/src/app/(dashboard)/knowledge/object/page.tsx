import { GenericDataTable, objectTableConfig } from '@/components/generic-data-table';
import { KnowledgeListPage } from '@/components/knowledge/knowledge-list-page';

export default function ObjectKnowledgePage() {
  return (
    <KnowledgeListPage domain="object">
      <div className="hg-iast">
        <GenericDataTable config={objectTableConfig} />
      </div>
    </KnowledgeListPage>
  );
}
