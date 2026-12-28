"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { Search } from "lucide-react";

import { Poster } from "@/components/imdb/Poster";
import {
  searchScopes,
  scopeCategory,
  searchKeyAction,
  toSuggestions,
  type SearchScope,
  type Suggestion,
} from "@/lib/header-search";
import { fetchSuggestions } from "@/lib/client-records";
import type { HeritageCategory, RecordCard } from "@/lib/heritage-record";
import { useLanguage } from "@/lib/use-language";
import { useOfferedCategories } from "@/lib/use-offered-categories";
import { useT } from "@/lib/use-t";

const MIN_CHARS = 2;
const DEBOUNCE_MS = 200;

type SuggestFn = (query: string, category?: HeritageCategory, signal?: AbortSignal) => Promise<RecordCard[]>;

interface SearchComboboxProps {
  /** Where suggestions come from; defaults to this site's `/api/suggest`. */
  suggest?: SuggestFn;
  inputRef?: React.Ref<HTMLInputElement>;
  autoFocus?: boolean;
  /** Called after navigation, e.g. to close the mobile sheet. */
  onNavigate?: () => void;
}

/** Scoped search with suggestions, following the ARIA combobox pattern. */
export function SearchCombobox({
  suggest = fetchSuggestions,
  inputRef,
  autoFocus,
  onNavigate,
}: SearchComboboxProps) {
  const router = useRouter();
  const language = useLanguage();
  const scopes = searchScopes(useOfferedCategories());
  const t = useT("home");
  const uid = useId();
  const listId = `${uid}-list`;
  const [scope, setScope] = useState<SearchScope>("all");
  const [query, setQuery] = useState("");
  const [records, setRecords] = useState<RecordCard[]>([]);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);

  const trimmed = query.trim();
  const canSuggest = trimmed.length >= MIN_CHARS;

  useEffect(() => {
    if (!canSuggest) return;
    const ctrl = new AbortController();
    // Debounced, and the previous request is cancelled, so fast typing makes one request, not one per key.
    const timer = setTimeout(() => {
      suggest(trimmed, scopeCategory(scope), ctrl.signal)
        .then((found) => {
          setFailed(false);
          setRecords(found);
          setActive(-1);
          setOpen(true);
        })
        .catch(() => {
          if (!ctrl.signal.aborted) {
            setFailed(true);
            setRecords([]);
          }
        });
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [suggest, trimmed, scope, canSuggest]);

  const suggestions: Suggestion[] = canSuggest ? toSuggestions(records, language) : [];
  const expanded = open && canSuggest && suggestions.length > 0;
  const optionId = (i: number) => `${uid}-opt-${i}`;

  function go(href: string) {
    setOpen(false);
    router.push(href);
    onNavigate?.();
  }

  function submit() {
    const params = new URLSearchParams();
    if (trimmed) params.set("q", trimmed);
    const cat = scopeCategory(scope);
    if (cat) params.set("category", cat);
    const qs = params.toString();
    go(qs ? `/explore?${qs}` : "/explore");
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    const action = searchKeyAction(e.key, { active, count: expanded ? suggestions.length : 0 });
    if (!action) return;
    if (action.type === "move") {
      e.preventDefault();
      setActive(action.index);
    } else if (action.type === "select") {
      e.preventDefault();
      go(suggestions[action.index].href);
    } else if (action.type === "submit") {
      e.preventDefault();
      submit();
    } else if (open) {
      e.preventDefault();
      setOpen(false);
      setActive(-1);
    }
  }

  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="relative flex w-full items-center border border-outline bg-background focus-within:border-foreground focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-foreground"
    >
      <select
        aria-label={t("combobox.scope")}
        value={scope}
        onChange={(e) => setScope(e.target.value as SearchScope)}
        className="h-10 border-r bg-surface-low px-2 text-sm outline-none"
      >
        {scopes.map((s) => (
          <option key={s.key} value={s.key}>
            {s.key === "all" ? t("combobox.scopeAll") : t(`categories.${s.key}`)}
          </option>
        ))}
      </select>
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-label={t("search.label")}
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={expanded && active >= 0 ? optionId(active) : undefined}
        autoComplete="off"
        autoFocus={autoFocus}
        value={query}
        placeholder={t("combobox.placeholder")}
        onChange={(e) => {
          setQuery(e.target.value);
          if (e.target.value.trim().length < MIN_CHARS) setOpen(false);
        }}
        onKeyDown={onKeyDown}
        onFocus={() => canSuggest && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        className="h-10 min-w-0 flex-1 bg-transparent px-3 text-sm outline-none placeholder:text-muted-foreground"
      />
      <button
        type="submit"
        aria-label={t("search.submit")}
        className="inline-flex h-10 w-10 items-center justify-center hover:bg-surface-high"
      >
        <Search className="size-4" aria-hidden />
      </button>
      <div aria-live="polite" className="sr-only">
        {expanded
          ? t("combobox.available", { count: suggestions.length })
          : failed
            ? t("combobox.unavailable")
            : ""}
      </div>
      <ul
        id={listId}
        role="listbox"
        aria-label={t("combobox.suggestions")}
        hidden={!expanded}
        className="absolute inset-x-0 top-full z-50 border bg-background shadow-lg"
      >
        {expanded &&
          suggestions.map((s, i) => (
            <li
              key={s.slug}
              id={optionId(i)}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => go(s.href)}
              className={`flex cursor-pointer items-center gap-3 px-3 py-2 ${i === active ? "bg-surface-high" : "hover:bg-surface-low"}`}
            >
              <Poster name={s.primary} image={s.image} className="size-10 shrink-0 [&_span]:text-sm" />
              <span className="min-w-0">
                <span data-primary className="block truncate text-sm font-medium">
                  {s.primary}
                </span>
                {s.secondary && (
                  <span className="block truncate text-xs text-muted-foreground">{s.secondary}</span>
                )}
                <span className="block truncate text-xs text-muted-foreground">
                  {[s.type, s.location].filter(Boolean).join(" · ")}
                </span>
              </span>
            </li>
          ))}
      </ul>
    </form>
  );
}
