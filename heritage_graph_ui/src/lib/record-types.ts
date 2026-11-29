/**
 * One public word for each kind of record, used on every public page.
 *
 * The ontology's class names ("ArchitecturalStructure", "LivingGoddessTenure")
 * belong in the "For researchers" details, not in front of a visitor. The
 * words live in messages under `recordTypes.<NodeType>`.
 */

import { useTranslations } from 'next-intl';

import { rdfTypeToNodeType } from '@/lib/kg-graph';

export function useRecordTypeLabel(): (nodeType: string | null | undefined) => string {
  const t = useTranslations('recordTypes');
  return (nodeType) => {
    if (nodeType && t.has(nodeType)) return t(nodeType);
    return t('Other');
  };
}

/** NodeType for a graph node's rdf:types, or null. */
export function nodeTypeOf(types: string[] | undefined): string | null {
  return types?.length ? rdfTypeToNodeType(types) : null;
}
