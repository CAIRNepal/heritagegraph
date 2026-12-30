"use client";

import React, { useState, useCallback, useRef, useEffect, useId } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";

import { apiFetch, apiFetchJson, getApiErrorMessage } from "@/lib/api-client";
import { getPublicApiUrl } from "@/lib/api-base";

export interface SearchResult {
  id: number | string;
  name: string;
  type?: string;
  description?: string;
}

interface EntitySearchProps {
  label: string;
  endpoint: string;
  backendUrl?: string;
  /** Extra stable query pairs (ordering, pagination, filters) appended to search requests */
  extraQuery?: Record<string, string>;
  value?: SearchResult | null;
  onSelect: (entity: SearchResult | null) => void;
  placeholder?: string;
  /** @deprecated Stub name-only POST; prefer a full contribute form from the parent. */
  allowCreate?: boolean;
  onCreate?: (name: string) => void;
  disabled?: boolean;
  hasError?: boolean;
  className?: string;
  /** Hint when search has no / few matches (e.g. point user to full-form create on parent). */
  searchHint?: string;
  /** URL to the full contribute form for this relation's target class. When supplied,
   *  the empty-results state shows an actionable "Create new …" link instead of dead-ending. */
  createHref?: string;
  /** Label of the target class, used in the "Create new {createLabel}" link. */
  createLabel?: string;
  /**
   * Open the target class's form in place (drawer) instead of following
   * `createHref`, so the contribution in progress stays on screen. Receives
   * what was typed in the search box.
   */
  onCreateNew?: (query: string) => void;
}

const API_BASE = getPublicApiUrl();

export function EntitySearch({
  label,
  endpoint,
  backendUrl = API_BASE,
  extraQuery,
  value,
  onSelect,
  placeholder = "Search existing records...",
  allowCreate = false,
  onCreate,
  disabled = false,
  hasError = false,
  className,
  searchHint,
  createHref,
  createLabel,
  onCreateNew,
}: EntitySearchProps) {
  const { data: session } = useSession();
  const tSearch = useTranslations("contribute.entitySearch");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createDesc, setCreateDesc] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listboxId = useId();
  const inputId = useId();

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const search = useCallback(
    async (q: string) => {
      if (q.length < 2) {
        setResults([]);
        return;
      }

      setLoading(true);
      try {
        const qp = new URLSearchParams({ search: q });
        for (const [k, v] of Object.entries(extraQuery ?? {})) {
          if (v) qp.set(k, v);
        }
        const url = `${backendUrl}${endpoint}?${qp.toString()}`;
        const res = await apiFetch(url, {
          headers: { Accept: "application/json" },
        });
        const data = await res.json();
        const items: Record<string, unknown>[] = Array.isArray(data) ? data : data.results || [];
        // The API filters but does not rank: put the exact name first, then
        // names that start with the query, then the rest in API order.
        const needle = q.toLowerCase();
        const rank = (item: Record<string, unknown>) => {
          const n = String(item.name ?? item.title ?? "").toLowerCase();
          return n === needle ? 0 : n.startsWith(needle) ? 1 : 2;
        };
        const ranked = items.map((item, i) => ({ item, i })).sort((a, b) => rank(a.item) - rank(b.item) || a.i - b.i).map(({ item }) => item);
        setResults(
          ranked.slice(0, 10).map((item: Record<string, unknown>) => ({
            id: item.id as string | number,
            name:
              (item.name as string) ||
              (item.title as string) ||
              `#${item.id}`,
            type:
              (item.structure_type as string) ||
              (item.ritual_type as string) ||
              (item.guthi_type as string) ||
              (item.type as string) ||
              undefined,
            description: (item.description as string) || undefined,
          }))
        );
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    },
    [backendUrl, endpoint, extraQuery]
  );

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const q = e.target.value;
    setQuery(q);
    setShowDropdown(true);

    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => search(q), 250);
  };

  const handleInlineCreate = async () => {
    if (!createName.trim()) return;
    setIsCreating(true);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      const token = (session as any)?.accessToken;
      if (token) headers.Authorization = `Bearer ${token}`;

      const body: Record<string, string> = { name: createName.trim() };
      if (createDesc.trim()) body.description = createDesc.trim();

      const data = await apiFetchJson<{
        id: number | string;
        name?: string;
        title?: string;
      }>(`${backendUrl}${endpoint}`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });

      const newEntity: SearchResult = {
        id: data.id,
        name: data.name || data.title || createName,
      };
      onSelect(newEntity);
      setCreating(false);
      setCreateName("");
      setCreateDesc("");
    } catch (err) {
      toast.error(
        getApiErrorMessage(err, "Could not create this record. Please try again.")
      );
    } finally {
      setIsCreating(false);
    }
  };

  const openCreateDialog = (prefill: string) => {
    if (onCreate) {
      onCreate(prefill);
      return;
    }
    setCreateName(prefill);
    setCreateDesc("");
    setCreating(true);
    setShowDropdown(false);
    setQuery("");
  };

  if (value) {
    return (
      <div className={cn("space-y-2", className)}>
        {label && <Label>{label}</Label>}
        <div className="flex items-center gap-2 p-2 border bg-muted/50">
          <span className="text-sm font-medium">{value.name}</span>
          {value.type && (
            <Badge variant="secondary" className="text-xs">
              {value.type}
            </Badge>
          )}
          {!disabled && (
            <Button
              variant="ghost"
              size="sm"
              className="ml-auto text-xs h-6"
              onClick={() => onSelect(null)}
              type="button"
              aria-label={`Remove ${value.name}`}
            >
              ✕
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      <div className={cn("space-y-2 relative", className)} ref={wrapperRef}>
        {label && <Label htmlFor={inputId}>{label}</Label>}
        <Input
          id={inputId}
          value={query}
          onChange={handleInputChange}
          onFocus={() => query.length >= 2 && setShowDropdown(true)}
          placeholder={placeholder}
          disabled={disabled}
          role="combobox"
          aria-expanded={showDropdown && query.length >= 2}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-haspopup="listbox"
          className={hasError ? "ring-2 ring-destructive border-destructive/30" : ""}
        />
        {query.trim() ? (
          // Typed text is only a search: say so, so it is not mistaken for an answer.
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {tSearch("unpickedHint")}
          </p>
        ) : null}

        {showDropdown && query.length >= 2 && (
          <div
            id={listboxId}
            role="listbox"
            className="absolute z-50 w-full mt-1 bg-popover border max-h-60 overflow-y-auto"
          >
            {loading && (
              <div className="p-3 text-sm text-muted-foreground text-center">
                Searching...
              </div>
            )}

            {!loading && results.length === 0 && (
              <div className="p-3 text-sm text-center space-y-2">
                <p className="text-muted-foreground">
                  No matches for &ldquo;{query}&rdquo;.
                </p>
                {allowCreate ? (
                  <Button
                    variant="link"
                    size="sm"
                    className="mt-1"
                    onClick={() => openCreateDialog(query)}
                  >
                    + Create &quot;{query}&quot;
                  </Button>
                ) : onCreateNew ? (
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="mt-1"
                    onClick={() => {
                      setShowDropdown(false);
                      onCreateNew(query);
                    }}
                  >
                    + Create new {createLabel || "record"}
                  </Button>
                ) : createHref ? (
                  <Button
                    variant="link"
                    size="sm"
                    className="mt-1"
                    asChild
                  >
                    <Link href={createHref}>
                      + Create new {createLabel || "record"} →
                    </Link>
                  </Button>
                ) : searchHint ? (
                  <p className="text-xs text-muted-foreground">{searchHint}</p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Try a different spelling, or create the record from its own
                    contribute page.
                  </p>
                )}
              </div>
            )}

            {results.map((result) => (
              <button
                key={result.id}
                type="button"
                role="option"
                className="w-full text-left px-3 py-2 hover:bg-accent transition-colors"
                onClick={() => {
                  onSelect(result);
                  setShowDropdown(false);
                  setQuery("");
                }}
              >
                <div className="flex items-center gap-2">
                  <span className="text-sm">{result.name}</span>
                  {result.type && (
                    <Badge variant="outline" className="text-xs">
                      {result.type}
                    </Badge>
                  )}
                </div>
                {result.description && (
                  <p className="text-xs text-muted-foreground truncate">
                    {result.description}
                  </p>
                )}
              </button>
            ))}

            {!loading && results.length > 0 && allowCreate && (
              <div className="border-t px-3 py-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full text-xs text-muted-foreground"
                  onClick={() => openCreateDialog(query)}
                >
                  + Create new entry
                </Button>
              </div>
            )}

            {!loading && results.length > 0 && !allowCreate && searchHint && (
              <div className="border-t px-3 py-2">
                <p className="text-xs text-muted-foreground">{searchHint}</p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Inline create dialog (only when no external onCreate handler) */}
      {!onCreate && (
        <Dialog open={creating} onOpenChange={setCreating}>
          <DialogContent className="field-scope sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Create New Entry</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <Label htmlFor="create-name">Name *</Label>
                <Input
                  id="create-name"
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  placeholder="Enter a name..."
                  autoFocus
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="create-desc">Description</Label>
                <Textarea
                  id="create-desc"
                  value={createDesc}
                  onChange={(e) => setCreateDesc(e.target.value)}
                  placeholder="Brief description (optional)..."
                  rows={2}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                This creates a stub entry that will be reviewed and enriched by moderators.
              </p>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setCreating(false)}
                disabled={isCreating}
              >
                Cancel
              </Button>
              <Button
                onClick={handleInlineCreate}
                disabled={!createName.trim() || isCreating}
              >
                {isCreating ? "Creating..." : "Create & Select"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
