"use client";

import { useEffect, useRef, useState } from "react";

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
    <div ref={root} className="relative flex flex-wrap items-center gap-2">
      <button type="button" className={BUTTON} onClick={share}>
        Share
      </button>
      <button
        ref={citeButton}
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
      {/* Out of flow so a copy confirmation never shifts the buttons. */}
      <span role="status" className="absolute left-0 top-full mt-1 text-sm opacity-80">
        {status}
      </span>
      {citeOpen && (
        <div
          id="cite-panel"
          className="absolute left-0 top-full z-30 md:left-auto md:right-0 mt-2 w-[min(32rem,calc(100vw-2.5rem))] space-y-3 border bg-background p-4 text-foreground shadow-lg"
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
