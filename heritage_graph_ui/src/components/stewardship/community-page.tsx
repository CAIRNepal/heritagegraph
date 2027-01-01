"use client";

import { IconCircleCheck, IconCircleX, IconHelp, IconPlus, IconStack2, IconX } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { FilterChip } from "@/components/filter-chip";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { getApiErrorMessage } from "@/lib/api-client";

import type { RecordPage, StewardedRecord } from "./sensitivity-page";
import { ChipRow, Notice, PAGE_SIZE, type Page, ReasonDialog, type ReasonRequest, ResourceView, RowButton, Rows, SearchBox, StewardshipPage, Tag, query, useDates, useResource, useStewardshipApi } from "./shared";

interface Authority {
  id: string;
  name: string;
  kind: string;
  scope_note: string;
  stance: string;
  stance_note: string;
  stance_on: string | null;
  records: StewardedRecord[];
}

const KINDS = ["guthi", "organisation", "other"];
const STANCES = ["not_asked", "consented", "objected"];
const VIEWS = [
  { key: "", label: "all", icon: IconStack2 },
  { key: "not_asked", label: "not_asked", icon: IconHelp },
  { key: "consented", label: "consented", icon: IconCircleCheck },
  { key: "objected", label: "objected", icon: IconCircleX },
];

const EMPTY: Omit<Authority, "id" | "stance_on"> = {
  name: "",
  kind: "guthi",
  scope_note: "",
  stance: "not_asked",
  stance_note: "",
  records: [],
};

function RecordPicker({ chosen, onChange }: { chosen: StewardedRecord[]; onChange: (rows: StewardedRecord[]) => void }) {
  const t = useTranslations("stewardship");
  const { call } = useStewardshipApi();
  const [term, setTerm] = useState("");
  const [found, setFound] = useState<StewardedRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = (r: StewardedRecord) => `${r.record_type}.${r.record_id}`;

  const search = async () => {
    if (!term.trim()) return;
    setError(null);
    try {
      const page = await call<RecordPage>(`records/${query({ tier: "all", q: term.trim(), limit: 8 })}`);
      setFound(page.results);
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  return (
    <div className="space-y-2">
      <span className="font-medium">{t("community.records")}</span>
      {chosen.length ? (
        <ul className="flex flex-wrap gap-2">
          {chosen.map((r) => (
            <li key={key(r)} className="inline-flex items-center border border-border">
              <span className="px-2 break-all">{r.label}</span>
              <button
                type="button"
                aria-label={t("community.removeRecord", { name: r.label })}
                onClick={() => onChange(chosen.filter((c) => key(c) !== key(r)))}
                className="flex size-9 items-center justify-center border-l border-border focus-visible:outline-2 focus-visible:outline-ring"
              >
                <IconX aria-hidden className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex gap-2">
        <Input
          value={term}
          aria-label={t("community.findRecord")}
          placeholder={t("community.findRecord")}
          onChange={(e) => setTerm(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void search();
            }
          }}
        />
        <Button type="button" variant="outline" onClick={() => void search()}>
          {t("search")}
        </Button>
      </div>
      {error ? <p role="alert" className="text-destructive">{error}</p> : null}
      {found ? (
        found.length ? (
          <ul className="divide-y divide-border border border-border">
            {found.map((r) => (
              <li key={key(r)}>
                <button
                  type="button"
                  onClick={() => {
                    if (!chosen.some((c) => key(c) === key(r))) onChange([...chosen, r]);
                    setFound(null);
                    setTerm("");
                  }}
                  className="flex min-h-11 w-full items-center justify-between gap-3 px-3 text-left hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                >
                  <span className="break-all">{r.label}</span>
                  <span className="text-xs text-muted-foreground">{r.type_label}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">{t("community.noRecords")}</p>
        )
      ) : null}
    </div>
  );
}

function AuthorityDialog({ authority, onClose, onSaved }: { authority: Authority | "new" | null; onClose: () => void; onSaved: () => void }) {
  const t = useTranslations("stewardship");
  const { call } = useStewardshipApi();
  const [draft, setDraft] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(authority && authority !== "new" ? authority : EMPTY);
    setError(null);
  }, [authority]);

  const set = (next: Partial<typeof EMPTY>) => setDraft((d) => ({ ...d, ...next }));

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft.name.trim()) {
      setError(t("community.nameRequired"));
      return;
    }
    setSaving(true);
    setError(null);
    const body = {
      name: draft.name.trim(),
      kind: draft.kind,
      scope_note: draft.scope_note,
      stance: draft.stance,
      stance_note: draft.stance_note,
      records: draft.records.map(({ record_type, record_id }) => ({ record_type, record_id })),
    };
    try {
      if (authority === "new") await call("authorities/", "POST", body);
      else if (authority) await call(`authorities/${authority.id}/`, "PATCH", body);
      onSaved();
      onClose();
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={authority !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="field-scope max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t(authority === "new" ? "community.add" : "community.edit")}</DialogTitle>
          <DialogDescription>{t("community.informationOnly")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4 text-sm" noValidate>
          <label className="block space-y-1.5">
            <span className="font-medium">{t("community.name")}</span>
            <Input value={draft.name} maxLength={255} onChange={(e) => set({ name: e.target.value })} />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            {(
              [
                ["kind", KINDS, "community.kinds"],
                ["stance", STANCES, "community.stances"],
              ] as const
            ).map(([field, values, messages]) => (
              <div key={field} className="space-y-1.5">
                <span className="font-medium">{t(`community.${field}`)}</span>
                <Select value={draft[field]} onValueChange={(v) => set({ [field]: v })}>
                  <SelectTrigger aria-label={t(`community.${field}`)} className="w-full data-[size=default]:h-11">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {values.map((v) => (
                      <SelectItem key={v} value={v}>
                        {t(`${messages}.${v}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ))}
          </div>
          {draft.stance === "not_asked" ? null : (
            <label className="block space-y-1.5">
              <span className="font-medium">{t("community.stanceNote")}</span>
              <Textarea rows={3} value={draft.stance_note} maxLength={2000} onChange={(e) => set({ stance_note: e.target.value })} />
            </label>
          )}
          <label className="block space-y-1.5">
            <span className="font-medium">{t("community.scope")}</span>
            <Textarea rows={2} value={draft.scope_note} maxLength={2000} onChange={(e) => set({ scope_note: e.target.value })} />
          </label>
          <RecordPicker chosen={draft.records} onChange={(records) => set({ records })} />
          {error ? <p role="alert" className="text-destructive">{error}</p> : null}
          <Button type="submit" className="h-11 px-5" disabled={saving}>
            {saving ? t("saving") : t("save")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CommunityAuthorityPage() {
  const t = useTranslations("stewardship");
  const { call } = useStewardshipApi();
  const { day } = useDates();
  const [stance, setStance] = useState("");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Authority | "new" | null>(null);
  const [request, setRequest] = useState<ReasonRequest | null>(null);
  const resource = useResource<Page<Authority> & { stance_counts: Record<string, number> }>(
    `authorities/${query({ stance, q: term, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE })}`,
  );
  const rows = resource.data?.results ?? [];

  const remove = (authority: Authority) =>
    setRequest({
      title: t("community.removeTitle", { name: authority.name }),
      body: t("community.removeBody"),
      confirm: t("community.remove"),
      danger: true,
      run: async (reason) => {
        await call(`authorities/${authority.id}/${query({ reason })}`, "DELETE");
        resource.reload();
      },
    });

  return (
    <StewardshipPage page="community">
      <Notice>{t("community.informationOnly")}</Notice>
      <ChipRow label={t("community.filterLabel")}>
        {VIEWS.map((v) => (
          <FilterChip
            key={v.label}
            icon={v.icon}
            active={stance === v.key}
            count={v.key && resource.data ? (resource.data.stance_counts[v.key] ?? 0) : undefined}
            onClick={() => { setStance(v.key); setPage(1); }}
          >
            {v.key ? t(`community.stances.${v.label}`) : t("all")}
          </FilterChip>
        ))}
      </ChipRow>
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="flex-1">
          <SearchBox placeholder={t("community.search")} onSearch={(value) => { setTerm(value); setPage(1); }} />
        </div>
        <Button type="button" className="h-11 gap-2 px-5" onClick={() => setEditing("new")}>
          <IconPlus aria-hidden className="size-4" />
          {t("community.add")}
        </Button>
      </div>
      <ResourceView
        resource={resource}
        rows={rows.length}
        emptyTitle={t("community.emptyTitle")}
        emptyBody={t("community.emptyBody")}
        total={resource.data?.count}
        page={page}
        onPage={setPage}
      >
        <Rows label={t("pages.community.title")}>
          {rows.map((authority) => (
            <li key={authority.id} className="space-y-3 p-4">
              <div className="space-y-1.5">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-serif text-xl font-semibold break-words">{authority.name}</span>
                  <Tag>{t(`community.kinds.${authority.kind}`)}</Tag>
                  <Tag tone={authority.stance === "objected" ? "danger" : authority.stance === "consented" ? "strong" : "plain"}>
                    {t(`community.stances.${authority.stance}`)}
                    {authority.stance_on ? ` · ${day(authority.stance_on)}` : ""}
                  </Tag>
                </p>
                {authority.stance_note ? <p className="text-sm break-words">{authority.stance_note}</p> : null}
                {authority.scope_note ? <p className="text-sm break-words text-muted-foreground">{authority.scope_note}</p> : null}
                <p className="flex flex-wrap gap-1.5">
                  {authority.records.map((r) => (
                    <Tag key={`${r.record_type}.${r.record_id}`}>
                      <span className="break-all">{r.label}</span>
                    </Tag>
                  ))}
                  {authority.records.length === 0 ? <span className="text-sm text-muted-foreground">{t("community.noneLinked")}</span> : null}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <RowButton onClick={() => setEditing(authority)}>{t("community.edit")}</RowButton>
                <RowButton danger onClick={() => remove(authority)}>{t("community.remove")}</RowButton>
              </div>
            </li>
          ))}
        </Rows>
      </ResourceView>
      <AuthorityDialog authority={editing} onClose={() => setEditing(null)} onSaved={resource.reload} />
      <ReasonDialog request={request} onClose={() => setRequest(null)} />
    </StewardshipPage>
  );
}
