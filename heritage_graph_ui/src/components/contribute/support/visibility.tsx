"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

import { request, useLoad } from "./api";
import { Choices, Field, Loaded, Section, useSubmit } from "./common";

export type Visibility = "public" | "community" | "sensitive";

const STORED: Record<Visibility, { access_tier: string }> = {
  public: { access_tier: "public" },
  community: { access_tier: "community_only" },
  sensitive: { access_tier: "sensitive_indigenous" },
};
const RANK: Record<string, number> = { public: 0, restricted: 1, org_only: 1, community_only: 2, sensitive_indigenous: 3 };

/**
 * What goes into the request that creates the record, so that it is never
 * public, not even between two requests.
 */
export function visibilityPayload(choice: Visibility) {
  return choice === "public" ? {} : STORED[choice];
}

export function VisibilityFields({ value, onChange, reason, onReason, current, canLoosen = false, error }: {
  value: Visibility | "";
  onChange: (next: Visibility) => void;
  reason: string;
  onReason: (next: string) => void;
  /** The stored tier; choices more open than it are off unless `canLoosen`. */
  current?: string;
  canLoosen?: boolean;
  error?: string;
}) {
  const t = useTranslations("contributorSupport.visibility");
  const floor = canLoosen || !current ? 0 : (RANK[current] ?? 3);
  const icons = { public: "community", community: "heritage-site", sensitive: "deity" } as const;
  return (
    <div className="space-y-4">
      <Choices
        legend={t("legend")}
        value={value}
        onChange={onChange}
        options={(["public", "community", "sensitive"] as const).map((v) => ({
          value: v,
          label: t(`${v}.label`),
          hint: t(`${v}.hint`),
          icon: icons[v],
          disabled: RANK[STORED[v].access_tier] < floor,
        }))}
      />
      {value && value !== "public" ? (
        <Field label={t("reason")} hint={t("reasonHint")} error={error}>
          {(id) => <Textarea id={id} rows={2} maxLength={300} value={reason} onChange={(e) => onReason(e.target.value)} />}
        </Field>
      ) : null}
      {current && !canLoosen && floor > 0 ? <p className="text-sm text-muted-foreground">{t("onlyStricter")}</p> : null}
    </div>
  );
}

interface VisibilityState {
  visibility: Visibility | "restricted";
  access_tier: string;
  reason: string;
  can_loosen: boolean;
  record_name: string;
}

export function VisibilityPanel({ entityId }: { entityId: string }) {
  const t = useTranslations("contributorSupport.visibility");
  const path = `records/${entityId}/visibility/`;
  const state = useLoad<VisibilityState>(path);
  const submit = useSubmit();
  const [choice, setChoice] = useState<Visibility | "">("");
  const [reason, setReason] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!state.data) return;
    setChoice(state.data.visibility === "restricted" ? "" : state.data.visibility);
    setReason(state.data.reason);
  }, [state.data]);

  return (
    <Section icon="settings" title={t("title")} hint={t("hint")}>
      <Loaded state={state} onRetry={state.reload}>
        {(data) => (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setSaved(false);
              if (!choice) return;
              const ok = await submit.run(async (token) => {
                await request(token, path, "POST", { visibility: choice, reason });
                state.reload();
              });
              setSaved(ok);
            }}
          >
            {data.visibility === "restricted" ? <p className="text-sm">{t("restrictedNow")}</p> : null}
            <VisibilityFields value={choice} onChange={setChoice} reason={reason} onReason={setReason} current={data.access_tier} canLoosen={data.can_loosen} error={submit.errors.reason} />
            {submit.feedback}
            {saved ? (
              <p role="status" className="border border-primary bg-primary/10 p-3 text-sm">
                {t("saved")}
              </p>
            ) : null}
            <Button type="submit" className="min-h-11" disabled={submit.sending || !choice}>
              {submit.sending ? t("saving") : t("save")}
            </Button>
          </form>
        )}
      </Loaded>
    </Section>
  );
}
