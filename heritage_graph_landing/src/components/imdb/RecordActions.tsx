"use client";

import { useEffect } from "react";

import { recordView, toggleSaved, toggleVisited } from "@/lib/local-store";
import { useLocalStore } from "@/lib/use-local-store";
import { useT } from "@/lib/use-t";

interface RecordActionsProps {
  slug: string;
}

const BUTTON = "border border-current/40 px-3 py-1.5 text-sm hover:underline";

/** Save / Mark as visited buttons; also logs this record to recently viewed. */
export function RecordActions({ slug }: RecordActionsProps) {
  const t = useT("record.actions");
  const { saved, visited } = useLocalStore();

  useEffect(() => {
    recordView(slug);
  }, [slug]);

  return (
    <>
      <button
        type="button"
        className={BUTTON}
        aria-pressed={saved.includes(slug)}
        onClick={() => toggleSaved(slug)}
      >
        {saved.includes(slug) ? t("saved") : t("save")}
      </button>
      <button
        type="button"
        className={BUTTON}
        aria-pressed={visited.includes(slug)}
        onClick={() => toggleVisited(slug)}
      >
        {visited.includes(slug) ? t("visited") : t("markVisited")}
      </button>
    </>
  );
}
