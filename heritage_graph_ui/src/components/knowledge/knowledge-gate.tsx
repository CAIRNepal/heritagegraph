'use client';

import type { ReactNode } from 'react';

import { SignedOutRedirect } from '@/components/signed-out-redirect';

/** Record type (knowledge domain) → the museum's broad kind filter. */
const KIND_FOR_DOMAIN: Record<string, string> = {
  structure: 'tangible',
  monument: 'tangible',
  iconography: 'tangible',
  entity: 'tangible',
  location: 'spatial',
  deity: 'conceptual',
  tradition: 'conceptual',
  syncretism: 'conceptual',
  festival: 'event',
  ritual: 'event',
  event: 'event',
  period: 'temporal',
  calendar: 'temporal',
  person: 'actor',
  guthi: 'actor',
  caste_group: 'actor',
  source: 'provenance',
};

/** Resource IRI segment when it differs from the knowledge domain key. */
const SEGMENT_FOR_DOMAIN: Record<string, string> = { entity: 'culturalentity' };

/**
 * The /knowledge tables are a contributor's and curator's tool: they list
 * every workflow state, pending and declined included. A signed-out visitor
 * is sent to the public equivalent: a record view to the record page, a type
 * list to the museum filtered to that kind.
 */
export function publicPathForKnowledge(pathname: string): string {
  const view = pathname.match(/^\/knowledge\/([^/]+)\/view\/([^/]+)/);
  if (view) {
    const segment = SEGMENT_FOR_DOMAIN[view[1]] ?? view[1];
    return `/records/${segment}/${view[2]}`;
  }
  const list = pathname.match(/^\/knowledge\/([^/]+)/);
  const kind = list ? KIND_FOR_DOMAIN[list[1]] : null;
  return kind ? `/heritage-museum?kind=${kind}` : '/heritage-museum';
}

export function KnowledgeGate({ children }: { children: ReactNode }) {
  return <SignedOutRedirect to={publicPathForKnowledge}>{children}</SignedOutRedirect>;
}
