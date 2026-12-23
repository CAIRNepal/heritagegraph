"use client";

import { useEffect, useRef, useState } from "react";

import { MediaFigure } from "@/components/imdb/sections/MediaFigure";
import type { MediaItem } from "@/lib/heritage-record";
import { partitionGallery, stepIndex } from "@/lib/evidence";
import { useT } from "@/lib/use-t";

interface GallerySectionProps {
  items: MediaItem[];
  name: string;
  /** Thumbnails shown, the last carrying the "+N more" overlay. */
  limit?: number;
}

export function GallerySection({ items, name, limit = 5 }: GallerySectionProps) {
  const t = useT("recordSections");
  const { visible, hiddenCount } = partitionGallery(items, limit);
  const [open, setOpen] = useState<number | null>(null);
  const opener = useRef<HTMLElement | null>(null);

  function show(index: number, from: HTMLElement) {
    opener.current = from;
    setOpen(index);
  }
  function close() {
    setOpen(null);
    opener.current?.focus();
  }

  return (
    <>
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {visible.map((m, i) => {
          const isLast = i === visible.length - 1 && hiddenCount > 0;
          return (
            <li key={m.id}>
              <button
                type="button"
                onClick={(e) => show(i, e.currentTarget)}
                aria-label={
                  isLast
                    ? t("gallery.openWithMore", { caption: m.caption, count: hiddenCount })
                    : t("gallery.open", { caption: m.caption })
                }
                className="relative block w-full text-left"
              >
                <MediaFigure item={m} name={name} hideCredit />
                {isLast && (
                  <span className="absolute inset-0 flex items-center justify-center bg-scrim/60 font-serif text-2xl text-on-scrim">
                    {t("gallery.more", { count: hiddenCount })}
                  </span>
                )}
              </button>
              <p className="mt-1 text-xs text-muted-foreground">
                {m.credit} · {m.licence}
              </p>
            </li>
          );
        })}
      </ul>
      {open !== null && <Lightbox items={items} name={name} start={open} onClose={close} />}
    </>
  );
}

interface LightboxProps {
  items: MediaItem[];
  name: string;
  start: number;
  onClose: () => void;
}

function Lightbox({ items, name, start, onClose }: LightboxProps) {
  const t = useT("recordSections");
  const [index, setIndex] = useState(start);
  const dialog = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const item = items[index];

  useEffect(() => closeButton.current?.focus(), []);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowRight") setIndex((i) => stepIndex(i, 1, items.length));
    else if (e.key === "ArrowLeft") setIndex((i) => stepIndex(i, -1, items.length));
    else if (e.key === "Tab") {
      const focusable = dialog.current?.querySelectorAll<HTMLElement>("button");
      if (!focusable || focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  return (
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-label={t("gallery.dialog", { name })}
      onKeyDown={onKeyDown}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-scrim/90 p-6 text-on-scrim"
    >
      <button
        ref={closeButton}
        type="button"
        onClick={onClose}
        className="absolute right-4 top-4 border px-3 py-1"
      >
        {t("gallery.close")}
      </button>
      <div className="w-full max-w-4xl">
        <MediaFigure item={item} name={name} size="full" fit="contain" className="aspect-auto h-[60vh]" hideCredit />
        <p className="mt-3 font-sans text-lg">{item.caption}</p>
        <p className="text-sm opacity-80">
          {t("gallery.credit")}: {item.credit} · {t("gallery.licence")}:{" "}
          {item.licenceUrl ? (
            <a href={item.licenceUrl} rel="noopener noreferrer" className="underline">
              {item.licence}
            </a>
          ) : (
            item.licence
          )}
          {item.sourceUrl && (
            <>
              {" · "}
              <a href={item.sourceUrl} rel="noopener noreferrer" className="underline">
                {t("gallery.sourceFile")}
              </a>
            </>
          )}
        </p>
      </div>
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={() => setIndex((i) => stepIndex(i, -1, items.length))}
          className="border px-3 py-1"
        >
          {t("gallery.previous")}
        </button>
        <span aria-live="polite" className="text-sm">
          {index + 1} / {items.length}
        </span>
        <button
          type="button"
          onClick={() => setIndex((i) => stepIndex(i, 1, items.length))}
          className="border px-3 py-1"
        >
          {t("gallery.next")}
        </button>
      </div>
    </div>
  );
}
