"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { HgIcon } from "@/components/hg-icon";
import { Input } from "@/components/ui/input";

import { useLoad } from "./api";
import { Empty, Field, Loaded } from "./common";

/** Pick one record: your own first, or any published one by name. */
export function RecordPicker({ onPick }: { onPick: (id: string) => void }) {
  const t = useTranslations("contributorSupport.picker");
  const [q, setQ] = useState("");
  const state = useLoad<{ results: { id: string; name: string }[] }>(`records/?q=${encodeURIComponent(q.trim())}`);
  return (
    <div className="space-y-3">
      <Field label={t("search")} hint={t("hint")}>
        {(id) => <Input id={id} type="search" className="min-h-11" value={q} onChange={(e) => setQ(e.target.value)} />}
      </Field>
      <Loaded state={state} onRetry={state.reload}>
        {(data) =>
          data.results.length === 0 ? (
            <Empty icon="search">{t("none")}</Empty>
          ) : (
            <ul className="divide-y divide-border border border-border">
              {data.results.map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => onPick(r.id)} className="flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-muted">
                    <HgIcon name="heritage-site" size={18} className="shrink-0 text-primary" />
                    <span className="min-w-0 break-words">{r.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </div>
  );
}
