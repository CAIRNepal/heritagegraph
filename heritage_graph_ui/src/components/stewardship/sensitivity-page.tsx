"use client";

import { IconEyeOff, IconLock, IconShieldLock, IconStack2, IconTag, IconUsersGroup, IconWorld } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { FilterChip } from "@/components/filter-chip";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { getApiErrorMessage } from "@/lib/api-client";

import { ChipRow, PAGE_SIZE, type Page, ResourceView, RowButton, Rows, SearchBox, StewardshipPage, Tag, query, useResource, useStewardshipApi } from "./shared";

export interface StewardedRecord {
  record_type: string;
  type_label: string;
  record_id: number;
  label: string;
  access_tier: string;
  care_labels: string[];
  status: string;
  hidden?: boolean;
}

export type RecordPage = Page<StewardedRecord> & { types: { value: string; label: string }[] };

const TIERS = ["public", "restricted", "community_only", "sensitive_indigenous"];
const FILTERS = [
  { key: "restricted_any", icon: IconShieldLock },
  { key: "restricted", icon: IconLock },
  { key: "community_only", icon: IconUsersGroup },
  { key: "sensitive_indigenous", icon: IconEyeOff },
  { key: "public", icon: IconWorld },
  { key: "all", icon: IconStack2 },
];

function ChangeAccessDialog({ record, onClose, onSaved }: { record: StewardedRecord | null; onClose: () => void; onSaved: () => void }) {
  const t = useTranslations("stewardship");
  const { call } = useStewardshipApi();
  const [tier, setTier] = useState("public");
  const [labels, setLabels] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!record) return;
    setTier(record.access_tier);
    setLabels(record.care_labels.join("\n"));
    setReason("");
    setError(null);
  }, [record]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!record) return;
    if (!reason.trim()) {
      setError(t("reasonRequired"));
      return;
    }
    setSaving(true);
    try {
      await call(`records/${record.record_type}.${record.record_id}/access/`, "POST", {
        access_tier: tier,
        care_labels: labels.split("\n").map((l) => l.trim()).filter(Boolean),
        reason: reason.trim(),
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={record !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="field-scope max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("sensitivity.changeTitle", { name: record?.label ?? "" })}</DialogTitle>
          <DialogDescription>{t("sensitivity.changeBody")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4 text-sm" noValidate>
          <div className="space-y-1.5">
            <span className="font-medium">{t("sensitivity.tier")}</span>
            <Select value={tier} onValueChange={setTier}>
              <SelectTrigger aria-label={t("sensitivity.tier")} className="w-full data-[size=default]:h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TIERS.map((v) => (
                  <SelectItem key={v} value={v}>
                    {t(`tiers.${v}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-muted-foreground">{t(`tierHelp.${tier}`)}</p>
          </div>
          <label className="block space-y-1.5">
            <span className="font-medium">{t("sensitivity.labels")}</span>
            <Textarea rows={3} value={labels} onChange={(e) => setLabels(e.target.value)} />
            <span className="block text-muted-foreground">{t("sensitivity.labelsHelp")}</span>
          </label>
          <label className="block space-y-1.5">
            <span className="font-medium">{t("reason")}</span>
            <Input value={reason} maxLength={2000} onChange={(e) => setReason(e.target.value)} />
          </label>
          {error ? (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="submit" className="h-11 px-5" disabled={saving}>
            {saving ? t("saving") : t("save")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SensitivityPage() {
  const t = useTranslations("stewardship");
  const [tier, setTier] = useState("restricted_any");
  const [type, setType] = useState("all");
  const [labelled, setLabelled] = useState(false);
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<StewardedRecord | null>(null);
  const resource = useResource<RecordPage>(
    `records/${query({ tier, type: type === "all" ? "" : type, care: labelled ? "any" : "", q: term, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE })}`,
  );
  const rows = resource.data?.results ?? [];
  const [types, setTypes] = useState<RecordPage["types"]>([]);
  useEffect(() => {
    if (resource.data) setTypes(resource.data.types);
  }, [resource.data]);

  return (
    <StewardshipPage page="sensitivity">
      <ChipRow label={t("sensitivity.filterLabel")}>
        {FILTERS.map((f) => (
          <FilterChip key={f.key} icon={f.icon} active={tier === f.key} onClick={() => { setTier(f.key); setPage(1); }}>
            {t(`tiers.${f.key}`)}
          </FilterChip>
        ))}
        <FilterChip icon={IconTag} active={labelled} onClick={() => { setLabelled((v) => !v); setPage(1); }}>
          {t("sensitivity.labelledOnly")}
        </FilterChip>
      </ChipRow>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Select value={type} onValueChange={(v) => { setType(v); setPage(1); }}>
          <SelectTrigger aria-label={t("sensitivity.type")} className="bg-card data-[size=default]:h-11 sm:w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("sensitivity.allTypes")}</SelectItem>
            {types.map((v) => (
              <SelectItem key={v.value} value={v.value}>
                {v.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex-1">
          <SearchBox placeholder={t("sensitivity.search")} onSearch={(value) => { setTerm(value); setPage(1); }} />
        </div>
      </div>
      <ResourceView
        resource={resource}
        rows={rows.length}
        emptyTitle={t("sensitivity.emptyTitle")}
        emptyBody={t("sensitivity.emptyBody")}
        total={resource.data?.count}
        page={page}
        onPage={setPage}
      >
        <Rows label={t("pages.sensitivity.title")}>
          {rows.map((record) => (
            <li key={`${record.record_type}.${record.record_id}`} className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
              <div className="min-w-0 flex-1 basis-56 space-y-1.5">
                <p className="font-medium break-words">{record.label}</p>
                <p className="flex flex-wrap items-center gap-2">
                  <Tag>{record.type_label}</Tag>
                  <Tag tone={record.access_tier === "public" ? "plain" : "warning"}>{t(`tiers.${record.access_tier}`)}</Tag>
                  {record.hidden ? <Tag tone="danger">{t("takedowns.isHidden")}</Tag> : null}
                  {record.care_labels.map((label) => (
                    <Tag key={label} tone="strong">
                      <IconTag aria-hidden className="size-3" />
                      <span className="break-all">{label}</span>
                    </Tag>
                  ))}
                </p>
              </div>
              <RowButton onClick={() => setEditing(record)}>{t("sensitivity.change")}</RowButton>
            </li>
          ))}
        </Rows>
      </ResourceView>
      <ChangeAccessDialog record={editing} onClose={() => setEditing(null)} onSaved={resource.reload} />
    </StewardshipPage>
  );
}
