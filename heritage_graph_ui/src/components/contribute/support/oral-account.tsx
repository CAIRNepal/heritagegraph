"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { HgIcon } from "@/components/hg-icon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { request, useLoad } from "./api";
import { Choices, Empty, Field, Loaded, Section, useSubmit } from "./common";

export interface OralAccountValues {
  speaker_name: string;
  how_known: "" | "witnessed" | "told" | "family_tradition" | "guthi_tradition";
  place: string;
  told_when: string;
  agreed_to: "" | "publish" | "review_only";
  naming: "" | "named" | "anonymous";
}

interface OralAccountRow extends OralAccountValues {
  id: string;
}

export const EMPTY_ACCOUNT: OralAccountValues = { speaker_name: "", how_known: "", place: "", told_when: "", agreed_to: "", naming: "" };

const HOW = ["witnessed", "told", "family_tradition", "guthi_tradition"] as const;

export function OralAccountFields({ value, onChange, errors = {} }: { value: OralAccountValues; onChange: (next: OralAccountValues) => void; errors?: Record<string, string> }) {
  const t = useTranslations("contributorSupport.oral");
  const set = (patch: Partial<OralAccountValues>) => onChange({ ...value, ...patch });
  return (
    <div className="space-y-4">
      <Choices legend={t("how")} value={value.how_known} onChange={(how_known) => set({ how_known })} options={HOW.map((v) => ({ value: v, label: t(`howOptions.${v}`) }))} error={errors.how_known} />
      <Field label={t("name")} hint={t("nameHint")} error={errors.speaker_name}>
        {(id) => <Input id={id} className="min-h-11" maxLength={200} autoComplete="off" value={value.speaker_name} onChange={(e) => set({ speaker_name: e.target.value })} />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("place")}>{(id) => <Input id={id} className="min-h-11" maxLength={200} value={value.place} onChange={(e) => set({ place: e.target.value })} />}</Field>
        <Field label={t("when")} hint={t("whenHint")}>
          {(id) => <Input id={id} className="min-h-11" maxLength={100} value={value.told_when} onChange={(e) => set({ told_when: e.target.value })} />}
        </Field>
      </div>
      <Choices
        legend={t("agreed")}
        value={value.agreed_to}
        onChange={(agreed_to) => set({ agreed_to })}
        options={[
          { value: "publish", label: t("agreedOptions.publish") },
          { value: "review_only", label: t("agreedOptions.review_only") },
        ]}
      />
      <Choices
        legend={t("naming")}
        value={value.naming}
        onChange={(naming) => set({ naming })}
        options={[
          { value: "named", label: t("namingOptions.named") },
          { value: "anonymous", label: t("namingOptions.anonymous") },
        ]}
      />
      <p className="text-sm text-muted-foreground">{t("unanswered")}</p>
    </div>
  );
}

function AccountSummary({ row }: { row: OralAccountRow }) {
  const t = useTranslations("contributorSupport.oral");
  const facts: [string, string][] = [
    [t("how"), row.how_known ? t(`howOptions.${row.how_known}`) : ""],
    [t("name"), row.speaker_name],
    [t("place"), row.place],
    [t("when"), row.told_when],
    [t("agreed"), row.agreed_to ? t(`agreedOptions.${row.agreed_to}`) : t("notAnswered")],
    [t("naming"), row.naming ? t(`namingOptions.${row.naming}`) : t("notAnswered")],
  ];
  const named = row.naming === "named" && row.agreed_to === "publish";
  return (
    <div className="space-y-3">
      <p className="flex items-center gap-2 text-sm font-medium">
        <HgIcon name={named ? "community" : "person"} size={18} className="text-primary" />
        {named ? t("mayName") : t("mayNotName")}
      </p>
      <dl className="grid grid-cols-[minmax(6rem,10rem)_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
        {facts
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="min-w-0 break-words">{value}</dd>
            </div>
          ))}
      </dl>
    </div>
  );
}

interface Accounts {
  full: boolean;
  results: OralAccountRow[];
}

/** Read-only oral history context for the review page. Renders for reviewers. */
export function SpeakerContextPanel({ entityId }: { entityId: string }) {
  const t = useTranslations("contributorSupport.oral");
  const state = useLoad<Accounts>(`records/${entityId}/oral-accounts/`);
  // Most records have no spoken source: say nothing rather than fill the page.
  if (state.status === "loading" || (state.status === "ready" && state.data?.full && !state.data.results.length)) return null;
  return (
    <Section icon="oral-history" title={t("reviewTitle")} hint={t("reviewHint")}>
      <Loaded state={state} onRetry={state.reload}>
        {(data) =>
          !data.full ? (
            <p className="text-sm text-muted-foreground">{t("reviewersOnly")}</p>
          ) : (
            <ul className="divide-y divide-border">
              {data.results.map((row) => (
                <li key={row.id} className="py-3 first:pt-0 last:pb-0">
                  <AccountSummary row={row} />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </Section>
  );
}

export function OralAccountsEditor({ entityId }: { entityId: string }) {
  const t = useTranslations("contributorSupport.oral");
  const path = `records/${entityId}/oral-accounts/`;
  const state = useLoad<Accounts>(path);
  const submit = useSubmit();
  const [values, setValues] = useState<OralAccountValues>(EMPTY_ACCOUNT);
  const [editing, setEditing] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const close = () => {
    setValues(EMPTY_ACCOUNT);
    setEditing(null);
    setOpen(false);
    submit.setErrors({});
  };

  return (
    <Section icon="oral-history" title={t("title")} hint={t("hint")}>
      <Loaded state={state} onRetry={state.reload}>
        {(data) => (
          <div className="space-y-4">
            {!data.full ? (
              <p className="text-sm text-muted-foreground">{t("reviewersOnly")}</p>
            ) : data.results.length === 0 ? (
              <Empty icon="oral-history">{t("none")}</Empty>
            ) : (
              <ul className="space-y-3">
                {data.results.map((row) => (
                  <li key={row.id} className="border border-border p-3">
                    <AccountSummary row={row} />
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-11"
                        onClick={() => {
                          setValues(row);
                          setEditing(row.id);
                          setOpen(true);
                        }}
                      >
                        {t("edit")}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        className="min-h-11 text-destructive"
                        onClick={() =>
                          void submit.run(async (token) => {
                            await request(token, `oral-accounts/${row.id}/`, "DELETE");
                            state.reload();
                          })
                        }
                      >
                        {t("withdraw")}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {open ? (
              <form
                className="space-y-4 border-t border-border pt-4"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!values.how_known) {
                    submit.setErrors({ how_known: t("howRequired") });
                    return;
                  }
                  const ok = await submit.run(async (token) => {
                    await request(token, editing ? `oral-accounts/${editing}/` : path, editing ? "PATCH" : "POST", values);
                    state.reload();
                  });
                  if (ok) close();
                }}
              >
                <OralAccountFields value={values} onChange={setValues} errors={submit.errors} />
                {submit.feedback}
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" className="min-h-11" disabled={submit.sending}>
                    {submit.sending ? t("saving") : t("save")}
                  </Button>
                  <Button type="button" variant="outline" className="min-h-11" onClick={close}>
                    {t("cancel")}
                  </Button>
                </div>
              </form>
            ) : data.full ? (
              <>
                {submit.feedback}
                <Button type="button" variant="outline" className="min-h-11" onClick={() => setOpen(true)}>
                  <HgIcon name="contribute" size={18} />
                  {t("add")}
                </Button>
              </>
            ) : null}
          </div>
        )}
      </Loaded>
    </Section>
  );
}
