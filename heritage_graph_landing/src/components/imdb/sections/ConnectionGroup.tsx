"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { HgIcon } from "@/components/hg-icon";
import { Poster } from "@/components/imdb/Poster";
import type { RecordRelation, RelationEvidence, RelationGroup } from "@/lib/heritage-record";
import { useT } from "@/lib/use-t";

/** How many links of one sort are shown at first, and added at each step. */
const STEP = 12;

interface ConnectionGroupProps {
  label: string;
  items: RecordRelation[];
  /** The record being read, to ask for the links the page does not hold. */
  recordId?: string;
  /** The backend groups behind this label, with how many links each holds. */
  groups: RelationGroup[];
  /** Set for the records standing at this place; the heading is then worded here. */
  here?: { type: string };
}

interface Cursor {
  group: number;
  page: number;
}

function keyOf(r: RecordRelation): string {
  return [r.predicate, r.direction, r.syncreticType ?? "", r.target.slug ?? r.target.name].join("|");
}

/** `held` then whatever `more` adds, each link once and in the order first seen. */
export function mergeRelations(held: RecordRelation[], more: RecordRelation[]): RecordRelation[] {
  const byKey = new Map<string, RecordRelation>();
  for (const r of [...held, ...more]) if (!byKey.has(keyOf(r))) byKey.set(keyOf(r), r);
  return [...byKey.values()];
}

/** The citation and confidence behind one connection, closed until asked for. */
function Evidence({ evidence, name }: { evidence: RelationEvidence; name: string }) {
  const t = useT("recordSections");
  const { confidence, citation, source } = evidence;
  // The sentence around the name, so the name itself can be a link.
  const stated = t("connections.statedIn", { name: "\u0000" }).split("\u0000");
  return (
    <details className="group/evidence border border-t-0 text-sm">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-xs text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
        <HgIcon name="provenance" className="size-4 shrink-0 text-brand-gold" aria-hidden />
        <span aria-hidden>{confidence ? t(`connections.confidence.${confidence}`) : t("connections.evidence")}</span>
        <span className="sr-only">
          {t("connections.evidenceFor", { name })}
          {confidence ? `: ${t(`connections.confidence.${confidence}`)}` : ""}
        </span>
        <span aria-hidden className="ml-auto group-open/evidence:rotate-180">
          &#9662;
        </span>
      </summary>
      <div className="space-y-1 px-3 pb-3 break-words">
        {/* A plain line first; the exact citation is there for whoever needs it. */}
        {source?.name && (
          <p>
            {stated[0]}
            {source.url ? (
              <a href={source.url} rel="noopener noreferrer" className="underline">
                {source.name}
              </a>
            ) : (
              source.name
            )}
            {stated[1]}
            {source.removed ? ` (${t("connections.sourceRemoved")})` : ""}
          </p>
        )}
        {citation && <p className="text-xs text-muted-foreground">{citation}</p>}
        {source?.citation && source.citation !== citation && (
          <p className="text-xs text-muted-foreground">{source.citation}</p>
        )}
        {!citation && !source && <p className="text-muted-foreground">{t("connections.noCitation")}</p>}
      </div>
    </details>
  );
}

/** One sort of connection, with a way to see the rest a step at a time. */
export function ConnectionGroup({ label, here, items, recordId, groups }: ConnectionGroupProps) {
  const t = useT("recordSections");
  const heading = here ? [t("connections.here"), here.type].filter(Boolean).join(" · ") : label;
  const [fetched, setFetched] = useState<RecordRelation[]>([]);
  const [next, setNext] = useState<Cursor | null>(groups.length ? { group: 0, page: 1 } : null);
  const [visible, setVisible] = useState(STEP);
  const [focusAt, setFocusAt] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const rows = useRef<(HTMLElement | null)[]>([]);

  const all = mergeRelations(items, fetched);
  const shown = all.slice(0, visible);
  const total = Math.max(
    groups.reduce((sum, g) => sum + g.total, 0),
    all.length,
  );
  const more = shown.length < total && (all.length > shown.length || Boolean(recordId && next));

  // After a step, the reader carries on from the first link that was added.
  useEffect(() => {
    if (focusAt !== null) rows.current[focusAt]?.focus();
  }, [focusAt]);

  async function showMore() {
    setBusy(true);
    setFailed(false);
    const wanted = visible + STEP;
    // Ask the backend only while there are fewer links held than will be shown.
    const enough = Math.min(wanted, total);
    let list = all;
    let cursor = next;
    try {
      while (recordId && cursor && list.length < enough) {
        const group = groups[cursor.group];
        const query = new URLSearchParams({
          id: recordId,
          predicate: group.predicate,
          direction: group.direction,
          page: String(cursor.page),
        });
        if (group.type) query.set("type", group.type);
        if (group.syncreticType) query.set("syncreticType", group.syncreticType);
        const res = await fetch(`/api/relations?${query}`);
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as { results: RecordRelation[]; totalPages: number };
        list = mergeRelations(list, body.results);
        cursor =
          cursor.page < body.totalPages
            ? { group: cursor.group, page: cursor.page + 1 }
            : cursor.group + 1 < groups.length
              ? { group: cursor.group + 1, page: 1 }
              : null;
      }
    } catch {
      setFailed(true);
    }
    const now = Math.min(wanted, list.length);
    setFetched(list);
    setNext(cursor);
    if (now > shown.length) {
      setVisible(wanted);
      setFocusAt(shown.length);
      setAnnouncement(t("connections.added", { count: now - shown.length, shown: now, total }));
    }
    setBusy(false);
  }

  return (
    <section aria-label={heading}>
      <h3 className="label-caps mb-2 text-muted-foreground">
        {heading}
        {total > shown.length && (
          <span className="ml-2 tabular-nums">{t("connections.showing", { shown: shown.length, total })}</span>
        )}
      </h3>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {shown.map((r, i) => {
          const target = r.target;
          const body = (
            <>
              {target.slug && (
                <Poster name={target.name} image={target.image} category={target.category} className="size-14 shrink-0" />
              )}
              <span className="min-w-0">
                <span className="block font-serif text-lg leading-5 [overflow-wrap:anywhere] group-hover:underline">{target.name}</span>
                <span className="block text-sm text-muted-foreground">{target.classLabel}</span>
              </span>
            </>
          );
          return (
            <li key={keyOf(r)} className="flex min-w-0 flex-col">
              {target.slug ? (
                <Link
                  href={`/heritage/${target.slug}`}
                  ref={(el) => {
                    rows.current[i] = el;
                  }}
                  className="group flex flex-1 items-center gap-3 border bg-surface-low p-2"
                >
                  {body}
                </Link>
              ) : (
                <div
                  tabIndex={-1}
                  ref={(el) => {
                    rows.current[i] = el;
                  }}
                  className="flex flex-1 items-center gap-3 border bg-surface-low p-3"
                >
                  {body}
                </div>
              )}
              {r.evidence && <Evidence evidence={r.evidence} name={target.name} />}
            </li>
          );
        })}
      </ul>
      {more && (
        <button
          type="button"
          onClick={showMore}
          disabled={busy}
          className="label-caps mt-3 inline-flex h-11 items-center border px-5 hover:border-foreground disabled:opacity-60"
        >
          {busy ? t("connections.loading") : t("connections.showMore")}
        </button>
      )}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
      {failed && (
        <p role="alert" className="mt-2 text-sm text-error">
          {t("connections.failed")}
        </p>
      )}
    </section>
  );
}
