"use client";

import { useEffect, useRef, useState } from "react";

import { RecordActions } from "@/components/imdb/RecordActions";
import { CITATION_STYLES, formatCitation, type CitationStyle } from "@/lib/cite";
import { useT } from "@/lib/use-t";

interface ShareCiteProps {
  title: string;
  slug?: string;
  /** Stable identifier (QID or local reference), cited so the reference survives a URL change. */
  identifier?: string;
  /** When the record's data last changed; the citation's year follows it, not today's date. */
  updatedAt?: string;
  /** Names of the sources the record rests on (removed ones excluded). */
  basedOn?: string[];
  /** A source the record once cited has been removed. */
  sourceRemoved?: boolean;
  /** The published version on screen; the citation names it. */
  version?: number;
  /** That version's permanent path (e.g. /heritage/hg-deity-4/v/3); the citation links there. */
  citePath?: string;
  /** The licence of the record's data, named in the citation. */
  licence?: { name: string; url?: string };
}

const BUTTON = "border border-current/40 px-3 py-1.5 text-sm hover:underline";

/** Share (Web Share API, copy-link fallback) and Cite this (APA, MLA, Chicago). */
export function ShareCite({ title, slug, identifier, updatedAt, basedOn, sourceRemoved, version, citePath, licence }: ShareCiteProps) {
  const t = useT("record.share");
  const [status, setStatus] = useState("");
  const [citeOpen, setCiteOpen] = useState(false);
  const [style, setStyle] = useState<CitationStyle>("apa");
  const root = useRef<HTMLDivElement>(null);
  const citeButton = useRef<HTMLButtonElement>(null);

  // The panel is a popover: Esc or a click outside closes it and focus returns to the button.
  useEffect(() => {
    if (!citeOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setCiteOpen(false);
      citeButton.current?.focus();
    }
    function onPointer(e: PointerEvent) {
      if (root.current && !root.current.contains(e.target as Node)) setCiteOpen(false);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [citeOpen]);

  // The page's own address without a query string or #fragment, so the reference is the record, not a view of it.
  const permalink = () =>
    typeof window === "undefined" ? "" : `${window.location.origin}${window.location.pathname}`;

  const citation = () => {
    const revised = updatedAt ? new Date(updatedAt) : undefined;
    return formatCitation(style, {
      title,
      publisher: "HeritageGraph",
      // A citation names a version and links to its permanent address, so it keeps resolving to
      // the facts and photographs that were cited even after the record changes.
      url: citePath && typeof window !== "undefined" ? `${window.location.origin}${citePath}` : permalink(),
      version,
      year: revised && !Number.isNaN(revised.getTime()) ? revised.getUTCFullYear() : new Date().getFullYear(),
      accessed: new Date(),
      identifier,
      basedOn,
      sourceRemoved,
      licence,
    });
  };

  async function copy(text: string, messageKey: string) {
    try {
      await navigator.clipboard.writeText(text);
      setStatus(t(messageKey));
    } catch {
      setStatus(t("copyFailed"));
    }
  }

  async function share() {
    const url = permalink();
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title, url });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
      }
    }
    await copy(url, "linkCopied");
  }

  return (
    <div ref={root} className="relative z-[35] flex flex-wrap items-center gap-2">
      <button type="button" className={BUTTON} onClick={share}>
        {t("share")}
      </button>
      <button
        ref={citeButton}
        type="button"
        className={BUTTON}
        aria-expanded={citeOpen}
        aria-controls="cite-panel"
        onClick={() => setCiteOpen((o) => !o)}
      >
        {t("cite")}
      </button>
      <div data-slot="record-actions" className="contents">
        {slug && <RecordActions slug={slug} />}
      </div>
      {/* Out of flow so a copy confirmation never shifts the buttons. */}
      <span role="status" className="absolute left-0 top-full mt-1 text-sm opacity-80">
        {status}
      </span>
      {citeOpen && (
        <div
          id="cite-panel"
          role="dialog"
          aria-label={t("citeDialog")}
          className="absolute left-0 top-full md:left-auto md:right-0 mt-2 w-[min(32rem,calc(100vw-2.5rem))] max-h-[70svh] space-y-3 overflow-y-auto border bg-background p-4 text-foreground shadow-lg"
        >
          <div role="group" aria-label={t("styleGroup")} className="flex gap-2">
            {CITATION_STYLES.map((s) => (
              <button
                key={s.style}
                type="button"
                aria-pressed={style === s.style}
                onClick={() => setStyle(s.style)}
                className="border px-3 py-1 text-sm aria-pressed:border-accent aria-pressed:text-accent"
              >
                {s.label}
              </button>
            ))}
          </div>
          <p className="whitespace-pre-wrap break-words font-sans text-sm">{citation()}</p>
          {sourceRemoved && (
            <p className="text-xs text-muted-foreground">
              {t("sourceRemovedNote")}
            </p>
          )}
          <button
            type="button"
            className="border px-3 py-1 text-sm hover:underline"
            onClick={() => copy(citation(), "citationCopied")}
          >
            {t("copyCitation")}
          </button>
        </div>
      )}
    </div>
  );
}
