"use client";

import { useState } from "react";

import { RecordActions } from "@/components/imdb/RecordActions";
import { CITATION_STYLES, formatCitation, type CitationStyle } from "@/lib/cite";

interface ShareCiteProps {
  title: string;
  slug?: string;
}

const BUTTON = "border border-current/40 px-3 py-1.5 text-sm hover:text-accent";

/** Share (Web Share API, copy-link fallback) and Cite this (APA, MLA, Chicago). */
export function ShareCite({ title, slug }: ShareCiteProps) {
  const [status, setStatus] = useState("");
  const [citeOpen, setCiteOpen] = useState(false);
  const [style, setStyle] = useState<CitationStyle>("apa");

  const citation = () =>
    formatCitation(style, {
      title,
      publisher: "HeritageGraph",
      url: typeof window === "undefined" ? "" : window.location.href,
      year: new Date().getFullYear(),
      accessed: new Date(),
    });

  async function copy(text: string, message: string) {
    try {
      await navigator.clipboard.writeText(text);
      setStatus(message);
    } catch {
      setStatus("Could not copy");
    }
  }

  async function share() {
    const url = window.location.href;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title, url });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
      }
    }
    await copy(url, "Link copied");
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={BUTTON} onClick={share}>
        Share
      </button>
      <button
        type="button"
        className={BUTTON}
        aria-expanded={citeOpen}
        aria-controls="cite-panel"
        onClick={() => setCiteOpen((o) => !o)}
      >
        Cite this
      </button>
      <div data-slot="record-actions" className="contents">
        {slug && <RecordActions slug={slug} />}
      </div>
      <span role="status" className="text-sm opacity-80">
        {status}
      </span>
      {citeOpen && (
        <div
          id="cite-panel"
          className="mt-2 w-full max-w-xl space-y-3 border bg-background p-4 text-foreground"
        >
          <div role="group" aria-label="Citation style" className="flex gap-2">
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
          <p className="font-serif text-sm">{citation()}</p>
          <button
            type="button"
            className="border px-3 py-1 text-sm hover:text-accent"
            onClick={() => copy(citation(), "Citation copied")}
          >
            Copy citation
          </button>
        </div>
      )}
    </div>
  );
}
