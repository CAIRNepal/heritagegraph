"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { ArrowLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { RecordFieldsEditor } from "@/components/knowledge/record-fields-editor";
import { Button } from "@/components/ui/button";
import { apiFetchJson, getApiErrorMessage } from "@/lib/api-client";
import { dataApiPath } from "@/lib/api-paths";
import {
  latestRevisionData,
  proposalChanges,
  proposalFields,
  proposalValues,
  typedRecord,
  type ProposalField,
  type ProposalValues,
} from "@/lib/knowledge/record-proposal";
import { fetchMyWorkItem } from "@/lib/my-work-api";
import { useOntology } from "@/lib/ontology/OntologyProvider";
import type { MyWorkDetail } from "@/lib/types/contribution";

interface ReviseContributionProps {
  entityId: string;
}

interface Loaded {
  item: MyWorkDetail;
  data: Record<string, unknown>;
  fields: ProposalField[];
  original: ProposalValues;
}

/** Answer a reviewer: their note above the fields it is about, then send it back. */
export function ReviseContribution({ entityId }: ReviseContributionProps) {
  const t = useTranslations("recordActions.revise");
  const tEditor = useTranslations("recordActions.editor");
  const router = useRouter();
  const { data: session } = useSession();
  const token = session?.accessToken;
  const signedIn = Boolean(token);
  const { getOntologyClass } = useOntology();
  const tracker = `/contribute/my-contributions/entity/${entityId}`;

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [values, setValues] = useState<ProposalValues>({});
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    void (async () => {
      try {
        const [item, record] = await Promise.all([
          fetchMyWorkItem(token, "entity", entityId),
          apiFetchJson<Record<string, unknown>>(`${dataApiPath("cultural-entities", entityId)}/`, {
            headers: { Authorization: `Bearer ${token}` },
          }),
        ]);
        if (cancelled) return;
        const data = {
          name: record.name,
          description: record.description,
          category: record.category,
          ...latestRevisionData(record),
        };
        const cls = getOntologyClass(typedRecord(record)?.domain ?? "entity");
        const fields = proposalFields(cls, data, tEditor("source"));
        const original = proposalValues(fields, data);
        setValues(original);
        setLoaded({ item, data, fields, original });
      } catch (err) {
        if (!cancelled) setError(getApiErrorMessage(err, t("loadFailed")));
      }
    })();
    return () => {
      cancelled = true;
    };
    // Filled once: a background token refresh must not overwrite typed changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityId, signedIn]);

  const back = (
    <Link
      href={tracker}
      className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden />
      {t("breadcrumb")}
    </Link>
  );

  if (error || (loaded && !loaded.item.links.revise)) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        {back}
        <p role="alert" className="border border-border bg-card p-5 text-sm">
          {error ?? t("notRevisable")}
        </p>
      </div>
    );
  }

  if (!loaded) {
    return (
      <p role="status" className="py-12 text-center text-muted-foreground">
        {t("loading")}
      </p>
    );
  }

  const { item, data, fields, original } = loaded;
  const changes = proposalChanges(original, values);
  const unchanged = Object.keys(changes).length === 0;

  const submit = async () => {
    setSending(true);
    try {
      await apiFetchJson(`${dataApiPath("cultural-entities", entityId, "create_revision")}/`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ data: { ...data, ...changes } }),
      });
      toast.success(t("sent"));
      router.push(tracker);
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("failed")));
      setSending(false);
    }
  };

  return (
    <form
      className="field-scope mx-auto max-w-2xl space-y-6 pb-12"
      onSubmit={(e) => {
        e.preventDefault();
        if (!unchanged && !sending) void submit();
      }}
    >
      <header className="space-y-2">
        {back}
        <h1 className="text-balance font-serif text-3xl font-semibold">{t("title", { name: item.title })}</h1>
        <p className="text-muted-foreground">{t("intro")}</p>
      </header>

      {item.latest_feedback ? (
        <section aria-labelledby="revise-feedback" className="space-y-1.5 border border-warning bg-warning-soft p-4 text-warning-on-soft">
          <h2 id="revise-feedback" className="text-sm font-semibold">{t("note")}</h2>
          <p className="whitespace-pre-wrap text-sm leading-relaxed">{item.latest_feedback.text}</p>
        </section>
      ) : null}

      <div className="border border-border bg-card p-5">
        <RecordFieldsEditor
          idPrefix="revise-field"
          fields={fields}
          values={values}
          changed={changes}
          onChange={(key, value) => setValues((v) => ({ ...v, [key]: value }))}
          disabled={sending}
        />
      </div>

      <div className="flex flex-wrap items-center justify-end gap-3">
        {unchanged ? <p className="mr-auto text-sm text-muted-foreground">{t("needChange")}</p> : null}
        <Button type="submit" disabled={unchanged || sending}>
          {sending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
          {t("submit")}
        </Button>
      </div>
    </form>
  );
}
