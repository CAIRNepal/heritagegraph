"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { ArrowLeft, GitFork, MessageSquare } from "lucide-react";

import { EntityComments } from "@/components/entity-comments";
import { ForkDiffPanel } from "@/components/fork-diff-panel";
import { ForkTreeView } from "@/components/fork-tree-view";
import { CiteEntityDialog } from "@/components/knowledge/cite-entity-dialog";
import { ContributePanel } from "@/components/knowledge/contribute-panel";
import { EntityMetadataGrid } from "@/components/knowledge/entity-metadata-grid";
import { EntityProvenanceCard } from "@/components/knowledge/entity-provenance-card";
import { EntityViewHeader } from "@/components/knowledge/entity-view-header";
import { OntologyUnavailablePanel } from "@/components/ontology/OntologyUnavailablePanel";
import { ReactionButtons } from "@/components/reaction-buttons";
import { ShareButton } from "@/components/share-button";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useForks, type CrossEntityDiff } from "@/hooks/use-contributions";
import { apiFetchJson, getApiErrorMessage } from "@/lib/api-client";
import { dataApiPath } from "@/lib/api-paths";
import { contributorFromRecord, nepaliNameFromRecord } from "@/lib/knowledge/entity-view-utils";
import { displayFacts, typedRecord } from "@/lib/knowledge/record-proposal";
import { fetchMyWorkItem } from "@/lib/my-work-api";
import type { OntologyField } from "@/lib/ontology";
import { useOntology } from "@/lib/ontology/OntologyProvider";
import { parseRecordRef } from "@/lib/record-photos";
import { archivalTextLink } from "@/lib/shell-styles";
import type { MyWorkDetail } from "@/lib/types/contribution";

const DOMAIN = "entity"; // Fixed domain for this route

/** What a fork changes, next to the record it came from. */
function ForkChanges({ originalId, forkId }: { originalId: string; forkId: string }) {
  const t = useTranslations("recordActions.view");
  const { getForkDiff } = useForks();
  const [diff, setDiff] = useState<CrossEntityDiff | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getForkDiff(originalId, forkId)
      .then((d) => !cancelled && setDiff(d))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [getForkDiff, originalId, forkId]);

  if (diff) return <ForkDiffPanel diff={diff} />;
  return (
    <p role="status" className="text-sm text-muted-foreground">
      {failed ? t("changesFailed") : t("changesLoading")}
    </p>
  );
}

export default function EntityViewPage() {
  const t = useTranslations("recordActions.view");
  const params = useParams();
  const router = useRouter();
  const { data: session, status: sessionStatus } = useSession();
  const token = session?.accessToken;
  const { getOntologyClass } = useOntology();
  const id = params.id as string;
  const entityClass = getOntologyClass(DOMAIN);

  const [record, setRecord] = useState<Record<string, unknown> | null>(null);
  const [mine, setMine] = useState<MyWorkDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("details");

  const fetchRecord = useCallback(async () => {
    setError(null);
    try {
      setRecord(
        await apiFetchJson<Record<string, unknown>>(`${dataApiPath("cultural-entities", id)}/`, {
          headers: {
            Accept: "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
        }),
      );
    } catch (err) {
      setRecord(null);
      setError(getApiErrorMessage(err, t("notFound")));
    }
  }, [id, token, t]);

  useEffect(() => {
    // Wait for the session: an unpublished record is a 404 without its token.
    if (sessionStatus !== "loading") void fetchRecord();
  }, [fetchRecord, sessionStatus]);

  useEffect(() => {
    setMine(null);
    if (!token) return;
    let cancelled = false;
    // Someone else's contribution answers 404, which is the normal case here.
    fetchMyWorkItem(token, "entity", id)
      .then((item) => !cancelled && setMine(item))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [id, token]);

  const typed = useMemo(() => (record ? typedRecord(record) : null), [record]);
  const facts = useMemo(() => (record ? displayFacts(record) : {}), [record]);

  if (!entityClass) {
    return <OntologyUnavailablePanel variant="knowledge" missingKey={DOMAIN} />;
  }

  const back = () => router.push(`/knowledge/${entityClass.key}`);
  const backLabel = t("back", { type: entityClass.labelPlural });

  if (error) {
    return (
      <div role="alert" className="space-y-4 py-12 text-center">
        <h1 className="font-serif text-2xl font-semibold">{t("notFound")}</h1>
        <p className="text-muted-foreground">{error}</p>
        <Button variant="outline" onClick={back}>
          <ArrowLeft className="mr-2 h-4 w-4" aria-hidden /> {backLabel}
        </Button>
      </div>
    );
  }

  if (!record) {
    return (
      <p role="status" className="py-12 text-center text-muted-foreground">
        {t("loading")}
      </p>
    );
  }

  const factsClass = (typed && getOntologyClass(typed.domain)) || entityClass;
  const sections = factsClass.sections ?? [{ key: "basic", label: t("details") }];
  const fieldsBySection: Record<string, OntologyField[]> = Object.fromEntries(
    sections.map((s) => [
      s.key,
      factsClass.fields
        .filter((f) => (f.section || "basic") === s.key && f.key in facts)
        .sort((a, b) => (a.order || 99) - (b.order || 99)),
    ]),
  );

  const displayName = (record.name as string) || `${entityClass.label} #${id}`;
  const status = record.status as string | undefined;
  const published = status === "accepted";
  const parentId = (record.parent_entity as string | null) ?? null;
  const createdAt = record.created_at as string | undefined;
  // A fork copies the original's back-link, so its typed record is the
  // original's: editing that from here would change the wrong record.
  const ownTyped = typed && !parentId ? typed : null;
  const photoRef = ownTyped ? `hg-${ownTyped.domain}-${ownTyped.pk}` : null;

  return (
    <>
      <EntityViewHeader
        displayName={displayName}
        nepaliName={nepaliNameFromRecord(record)}
        entityTypeLabel={factsClass.label}
        // Both mean "a reviewer has it" to a reader; whose turn it is shows in the panel.
        status={status === "pending_revision" ? "pending_review" : status}
        subtitleParts={[]}
        onBack={back}
        backAriaLabel={backLabel}
        actions={
          <>
            <ReactionButtons entityId={id} size="sm" />
            <CiteEntityDialog title={displayName} typeLabel={factsClass.label} date={createdAt} id={id} />
            <ShareButton entityId={id} entityName={displayName} unpublished={!published} />
          </>
        }
      />

      {parentId ? (
        <p className="mb-6 flex items-center gap-2 border border-border bg-muted px-4 py-3 text-sm">
          <GitFork className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <span>
            {t.rich("forkOf", {
              name: (record.parent_entity_name as string) || t("originalFallback"),
              original: (chunks) => (
                <Link href={`/knowledge/entity/view/${parentId}`} className={archivalTextLink}>
                  {chunks}
                </Link>
              ),
            })}
          </span>
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2">
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="h-auto flex-wrap justify-start">
              <TabsTrigger value="details">{t("details")}</TabsTrigger>
              {parentId ? <TabsTrigger value="changes">{t("changes")}</TabsTrigger> : null}
              <TabsTrigger value="discussion" className="gap-1.5">
                <MessageSquare className="h-3.5 w-3.5" aria-hidden />
                {t("discussion")}
              </TabsTrigger>
              <TabsTrigger value="versions" className="gap-1.5">
                <GitFork className="h-3.5 w-3.5" aria-hidden />
                {t("versions")}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="details" className="mt-4 space-y-4">
              {Object.keys(facts).length > 0 ? (
                <EntityMetadataGrid
                  ontologyClass={factsClass}
                  record={facts}
                  sections={sections}
                  fieldsBySection={fieldsBySection}
                />
              ) : (
                <p className="border border-dashed border-border p-6 text-sm text-muted-foreground">
                  {t("noFacts")}
                </p>
              )}
              {ownTyped && published ? (
                <p className="text-sm">
                  <Link
                    href={`/knowledge/${ownTyped.domain}/view/${encodeURIComponent(ownTyped.pk)}`}
                    className={archivalTextLink}
                  >
                    {t("fullRecord", { type: factsClass.label.toLowerCase() })}
                  </Link>
                </p>
              ) : null}
            </TabsContent>

            {parentId ? (
              <TabsContent value="changes" className="mt-4 border border-border bg-card p-4">
                <ForkChanges originalId={parentId} forkId={id} />
              </TabsContent>
            ) : null}

            <TabsContent value="discussion" className="mt-4 border border-border bg-card p-4">
              <EntityComments entityId={id} />
            </TabsContent>

            <TabsContent value="versions" className="mt-4 border border-border bg-card p-4">
              <ForkTreeView entityId={id} />
            </TabsContent>
          </Tabs>
        </div>

        <aside className="space-y-4">
          <ContributePanel
            entityId={id}
            entityName={displayName}
            published={published}
            editHref={
              ownTyped
                ? `/contribute/${ownTyped.domain}?id=${encodeURIComponent(ownTyped.pk)}&intent=edit`
                : null
            }
            photosHref={photoRef && parseRecordRef(photoRef) ? `/contribute/photos?record=${photoRef}` : null}
            mine={mine}
            signedIn={sessionStatus === "authenticated"}
            onDiscuss={() => setActiveTab("discussion")}
          />
          <EntityProvenanceCard
            createdAt={createdAt}
            updatedAt={record.updated_at as string | undefined}
            contributor={contributorFromRecord(record)}
          />
        </aside>
      </div>
    </>
  );
}
