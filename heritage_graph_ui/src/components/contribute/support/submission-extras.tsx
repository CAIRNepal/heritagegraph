"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

import { HgIcon } from "@/components/hg-icon";
import { Button } from "@/components/ui/button";

import { request, useToken } from "./api";
import { Section } from "./common";
import { EMPTY_ACCOUNT, OralAccountFields, type OralAccountValues } from "./oral-account";
import { PhotoQueue, uploadRecordPhotos, type QueuedPhoto } from "./record-photos";
import { VisibilityFields, visibilityPayload, type Visibility } from "./visibility";

/** What could not be sent with a new record, kept for the page that retries it. */
const leftovers = new Map<string, QueuedPhoto[]>();

export function takeLeftovers(entityId: string): QueuedPhoto[] {
  return leftovers.get(entityId) ?? [];
}

/**
 * Who may see it, who told it and photos, asked inside the new-record form.
 *
 * `panel` goes in the form, `payload()` is spread into the create request, and
 * `afterCreate(entityId)` sends the rest. When it returns an address, send the
 * contributor there: to retry what failed, or to cite the inscription.
 */
export function useSubmissionExtras() {
  const t = useTranslations("contributorSupport.extras");
  const token = useToken();
  const [visibility, setVisibility] = useState<Visibility>("public");
  const [reason, setReason] = useState("");
  const [told, setTold] = useState(false);
  const [account, setAccount] = useState<OralAccountValues>(EMPTY_ACCOUNT);
  const [photos, setPhotos] = useState<QueuedPhoto[]>([]);
  const [inscription, setInscription] = useState(false);
  const unfinished = useRef(false);

  /** A message when something must be answered before submitting, else null. */
  function problem(): string | null {
    if (visibility !== "public" && !reason.trim()) return t("needReason");
    if (told && !account.how_known) return t("needHow");
    if (unfinished.current) return t("unqueuedPhoto");
    return null;
  }

  async function afterCreate(entityId: string): Promise<string | null> {
    if (!token || !entityId) return null;
    const failed: string[] = [];
    // The record is already protected by `payload()`; this stores the reason.
    if (visibility !== "public") {
      await request(token, `records/${entityId}/visibility/`, "POST", { visibility, reason }).catch(() => failed.push("visibility"));
    }
    if (told) {
      await request(token, `records/${entityId}/oral-accounts/`, "POST", account).catch(() => failed.push("account"));
    }
    const unsent = await uploadRecordPhotos(token, entityId, photos);
    if (unsent.length) {
      leftovers.set(entityId, unsent);
      failed.push("photos");
    }
    if (failed.length) return `/contribute/consent/${entityId}?failed=${failed.join(",")}`;
    return inscription ? `/contribute/inscriptions?record=${entityId}` : null;
  }

  const panel = (
    <div className="space-y-4">
      <Section icon="settings" title={t("visibilityTitle")}>
        <VisibilityFields value={visibility} onChange={setVisibility} reason={reason} onReason={setReason} />
      </Section>
      <Section icon="oral-history" title={t("toldTitle")} hint={t("toldHint")}>
        <Button type="button" variant="outline" className="min-h-11" aria-expanded={told} onClick={() => setTold(!told)}>
          {told ? t("removeAccount") : t("addAccount")}
        </Button>
        {told ? <OralAccountFields value={account} onChange={setAccount} /> : null}
      </Section>
      <Section icon="upload" title={t("photosTitle")} hint={t("photosHint")}>
        <PhotoQueue value={photos} onChange={setPhotos} onDraft={(open) => (unfinished.current = open)} />
      </Section>
      <label className="flex min-h-11 items-center gap-3 border border-border bg-card px-4 py-3 text-sm">
        <input type="checkbox" className="size-5 accent-primary" checked={inscription} onChange={(e) => setInscription(e.target.checked)} />
        <HgIcon name="manuscript" size={20} className="text-primary" />
        {t("inscriptionNext")}
      </label>
    </div>
  );

  return { sectionLabel: t("section"), panel, problem, payload: () => visibilityPayload(visibility), afterCreate };
}
