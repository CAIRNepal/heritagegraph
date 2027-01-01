"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";

import { EntitySearch } from "@/components/contribute/entity-search";
import type { SourceAnswer } from "@/components/contribute/source-prompt";
import { HgIcon } from "@/components/hg-icon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetchJson } from "@/lib/api-client";
import { cidocApiPath } from "@/lib/api-paths";
import { cn } from "@/lib/utils";

import { authed, tap, useToken } from "./common";
import { composeBookCitation, type BookCitation } from "./logic";

const BLANK: BookCitation = { title: "", author: "", year: "", page: "" };

interface BookCitationHelperProps {
  value: SourceAnswer;
  onChange: (next: SourceAnswer) => void;
  disabled?: boolean;
}

/** Fills the source question from a book's title, author, year and page. */
export function BookCitationHelper({ value, onChange, disabled }: BookCitationHelperProps) {
  const t = useTranslations("contributeAids.book");
  const id = useId();
  const token = useToken();
  const [open, setOpen] = useState(false);
  const [book, setBook] = useState<BookCitation>(BLANK);
  const [source, setSource] = useState<{ id: string | number; name: string } | null>(null);
  const [used, setUsed] = useState("");
  const [failed, setFailed] = useState(false);
  const citation = composeBookCitation(book);

  const pick = async (next: { id: string | number; name: string } | null) => {
    setSource(next);
    setFailed(false);
    if (!next) return setBook({ ...BLANK, page: book.page });
    setBook({ ...BLANK, title: next.name, page: book.page });
    if (!token) return;
    try {
      const row = await apiFetchJson<{ author?: string; datacite_publication_year?: number | null }>(
        `${cidocApiPath("data_sources", String(next.id))}/`,
        authed(token),
      );
      setBook((b) => ({
        ...b,
        author: row.author ?? "",
        year: row.datacite_publication_year ? String(row.datacite_publication_year) : "",
      }));
    } catch {
      setFailed(true);
    }
  };

  const input = (key: keyof BookCitation, numeric = false) => (
    <div className="space-y-1">
      <Label htmlFor={`${id}${key}`}>{t(key)}</Label>
      <Input id={`${id}${key}`} className={cn(tap, "text-base sm:text-sm")} value={book[key]} disabled={disabled}
        inputMode={numeric ? "numeric" : undefined}
        onChange={(e) => setBook({ ...book, [key]: e.target.value })} />
    </div>
  );

  return (
    // Enter inside the helper must not move the question form on.
    <div className="space-y-3" onKeyDown={(e) => e.key === "Enter" && e.stopPropagation()}>
      <Button type="button" variant={open ? "default" : "outline"} className={cn(tap, "gap-2")} aria-expanded={open}
        disabled={disabled} onClick={() => setOpen(!open)}>
        <HgIcon name="manuscript" className="size-4" />
        {t("open")}
      </Button>
      {open ? (
        <div className="space-y-3 border border-border bg-card p-4">
          <div className="space-y-1">
            <p className="text-sm font-medium">{t("already")}</p>
            <EntitySearch label="" endpoint="/cidoc/data_sources/" value={source} onSelect={(s) => void pick(s)}
              placeholder={t("alreadyPlaceholder")} disabled={disabled} />
            {failed ? <p className="text-sm text-destructive" role="alert">{t("sourceFailed")}</p> : null}
          </div>
          {input("title")}
          {input("author")}
          <div className="grid grid-cols-2 gap-2">
            {input("year", true)}
            {input("page")}
          </div>
          {citation ? (
            <div className="space-y-2 border border-primary/40 bg-primary/5 p-3" aria-live="polite">
              <p className="text-sm">{citation}</p>
              <Button type="button" className={tap} disabled={disabled}
                onClick={() => {
                  onChange({ ...value, citation, source, kind: "published" });
                  setUsed(citation);
                }}>
                {used === citation ? t("used") : t("use")}
              </Button>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{t("needTitle")}</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
