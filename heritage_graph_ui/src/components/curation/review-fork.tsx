"use client";

import { IconArrowBarToUp, IconCircleX, IconGitMerge, IconLoader2 } from "@tabler/icons-react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch, getApiErrorMessage } from "@/lib/api-client";
import { legacyDataApiPath } from "@/lib/api-paths";
import { formatDay } from "@/lib/contribution-stage";
import { archivalSecondaryButton } from "@/lib/shell-styles";
import { cn } from "@/lib/utils";

import { personName, type ForkContext } from "./review-data";
import { Fact, TextLink } from "./review-parts";

const COMMENT_LIMIT = 5;

export function ForkDetails({ fork, entityId }: { fork: ForkContext; entityId: string }) {
  const locale = useLocale();
  const t = useTranslations("reviewWorkspace.forkDetails");
  const parentHref = `/knowledge/entity/view/${fork.parent_entity_id}`;
  const changed = Object.keys(fork.diff_summary ?? {});
  const comments = fork.parent_comments ?? [];
  return (
    <div className="space-y-4 text-sm">
      <dl className="flex flex-wrap gap-x-8 gap-y-2">
        <Fact label={t("original")}>
          <TextLink href={parentHref}>{fork.parent_entity_name}</TextLink>
        </Fact>
        <Fact label={t("reason")}>{fork.fork_reason_tag_display}</Fact>
        <Fact label={t("made")}>
          {t("madeFrom", { date: formatDay(locale, fork.created_at), number: fork.forked_from_revision_number ?? 0 })}
        </Fact>
      </dl>
      {fork.reason ? <p className="max-w-[65ch] break-words">{fork.reason}</p> : null}
      <p>
        {t("changed", { count: fork.diff_field_count })}
        {changed.length ? ` ${changed.map((k) => k.replace(/_/g, " ")).join(", ")}` : null}
      </p>
      <TextLink href={`/curation/forks?entity=${entityId}`}>{t("lineage")}</TextLink>
      {comments.length ? (
        <div className="space-y-2 border-t border-border pt-4">
          <p className="font-medium">{t("discussion", { count: comments.length })}</p>
          <ul className="space-y-3">
            {comments.slice(0, COMMENT_LIMIT).map((c) => (
              <li key={c.id}>
                <p className="text-muted-foreground">{t("comment", { name: personName(c.user), date: formatDay(locale, c.created_at) })}</p>
                <p className="line-clamp-3 break-words">{c.comment}</p>
                {c.replies?.length ? (
                  <p className="text-muted-foreground">{t("replies", { count: c.replies.length })}</p>
                ) : null}
              </li>
            ))}
          </ul>
          {comments.length > COMMENT_LIMIT ? <TextLink href={parentHref}>{t("allComments")}</TextLink> : null}
        </div>
      ) : null}
    </div>
  );
}

type ForkAction = "merge" | "promote" | "reject";

interface ForkActionsProps {
  fork: ForkContext;
  token?: string;
  onDone: () => void;
}

export function ForkActions({ fork, token, onDone }: ForkActionsProps) {
  const t = useTranslations("reviewWorkspace.forkActions");
  const id = useId();
  const [running, setRunning] = useState<ForkAction | null>(null);
  const [reason, setReason] = useState("");

  const act = async (action: ForkAction) => {
    setRunning(action);
    try {
      await apiFetch(`${legacyDataApiPath("forks", fork.fork_id, action)}/`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: action === "reject" ? JSON.stringify({ reason }) : undefined,
      });
      toast.success(t(`${action}Done`));
      onDone();
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("failed")));
    } finally {
      setRunning(null);
    }
  };

  const icon = (action: ForkAction, ActionIcon: typeof IconGitMerge) =>
    running === action ? (
      <IconLoader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />
    ) : (
      <ActionIcon aria-hidden className="size-4" />
    );

  return (
    <section aria-labelledby={`${id}-title`} className="field-scope space-y-4 border border-border bg-card p-5">
      <div>
        <h2 id={`${id}-title`} className="font-serif text-xl font-semibold">
          {t("title")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("lead")}</p>
      </div>
      <div className="space-y-1.5">
        <Button
          type="button"
          variant="outline"
          disabled={running !== null}
          onClick={() => act("merge")}
          className={cn(archivalSecondaryButton, "h-11 w-full gap-2")}
        >
          {icon("merge", IconGitMerge)}
          {t("merge")}
        </Button>
        <p className="text-sm text-muted-foreground">{t("mergeHint")}</p>
      </div>
      <div className="space-y-1.5">
        <Button
          type="button"
          variant="outline"
          disabled={running !== null}
          onClick={() => act("promote")}
          className={cn(archivalSecondaryButton, "h-11 w-full gap-2")}
        >
          {icon("promote", IconArrowBarToUp)}
          {t("promote")}
        </Button>
        <p className="text-sm text-muted-foreground">{t("promoteHint")}</p>
      </div>
      <div className="space-y-2 border-t border-border pt-4">
        <Label htmlFor={`${id}-reason`}>{t("reasonLabel")}</Label>
        <Textarea id={`${id}-reason`} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        <Button
          type="button"
          variant="destructive"
          disabled={running !== null || !reason.trim()}
          onClick={() => act("reject")}
          className="h-11 w-full gap-2"
        >
          {icon("reject", IconCircleX)}
          {t("reject")}
        </Button>
      </div>
    </section>
  );
}
