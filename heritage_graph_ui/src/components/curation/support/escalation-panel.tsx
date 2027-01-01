"use client";

import { IconSend, IconUserQuestion, IconUsers } from "@tabler/icons-react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";

import { dataApiPath } from "@/lib/api-paths";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatDay } from "@/lib/contribution-stage";

import {
  useSupportAction,
  useSupportResource,
  useSupportSummary,
} from "./support-api";
import { ActionError, EmptyNote, Loaded, SupportSection } from "./support-shell";

interface Expert {
  id: string;
  name: string;
  role: "community_reviewer" | "domain_expert" | "expert_curator";
  expertise_areas: string[];
}

function AskForm({ entityId }: { entityId: string }) {
  const t = useTranslations("reviewSupport");
  const experts = useSupportResource<Expert[]>(`${dataApiPath("review-support", entityId, "experts")}/`);
  const { run, busy, error } = useSupportAction();
  const [area, setArea] = useState("");
  const [expert, setExpert] = useState("");
  const [question, setQuestion] = useState("");
  const areaId = useId();
  const expertId = useId();
  const questionId = useId();

  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    const ok = await run("POST", `${dataApiPath("review-support", entityId, "escalations")}/`, {
      expert_id: expert,
      question,
    });
    if (ok) {
      setExpert("");
      setQuestion("");
    }
  };

  return (
    <Loaded load={experts.load} retry={experts.retry}>
      {(all) => {
        if (all.length === 0) return <EmptyNote icon={IconUsers}>{t("escalate.noExperts")}</EmptyNote>;
        const needle = area.trim().toLowerCase();
        const shown = all.filter(
          (e) => !needle || e.expertise_areas.some((a) => a.toLowerCase().includes(needle)),
        );
        return (
          <form onSubmit={send} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor={areaId} className="text-sm font-medium text-foreground">
                  {t("escalate.area")}
                </label>
                <Input
                  id={areaId}
                  value={area}
                  onChange={(e) => {
                    setArea(e.target.value);
                    setExpert("");
                  }}
                  placeholder={t("escalate.areaHint")}
                  className="h-11"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor={expertId} className="text-sm font-medium text-foreground">
                  {t("escalate.expert")}
                </label>
                <Select value={expert} onValueChange={setExpert}>
                  <SelectTrigger id={expertId} className="h-11! w-full">
                    <SelectValue placeholder={t("escalate.choose")} />
                  </SelectTrigger>
                  <SelectContent>
                    {shown.map((e) => (
                      <SelectItem key={e.id} value={e.id}>
                        {[e.name, t(`roles.${e.role}`), e.expertise_areas.join(", ")]
                          .filter(Boolean)
                          .join(" · ")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {shown.length === 0 ? <EmptyNote icon={IconUsers}>{t("escalate.noMatch")}</EmptyNote> : null}
            <div className="space-y-1">
              <label htmlFor={questionId} className="text-sm font-medium text-foreground">
                {t("escalate.question")}
              </label>
              <Textarea
                id={questionId}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                rows={3}
              />
              <p className="text-xs text-muted-foreground">{t("escalate.questionPrivacy")}</p>
            </div>
            <ActionError message={error} />
            <Button type="submit" className="h-11" disabled={busy || !expert || !question.trim()}>
              <IconSend aria-hidden className="size-4" />
              {t("escalate.send")}
            </Button>
          </form>
        );
      }}
    </Loaded>
  );
}

/** Feature 12: ask a named expert; the record stays in review. */
export function EscalationPanel({ entityId }: { entityId: string }) {
  const t = useTranslations("reviewSupport");
  const locale = useLocale();
  const { load, retry } = useSupportSummary(entityId);

  return (
    <Loaded load={load} retry={retry}>
      {(data) => (
        <SupportSection
          icon={IconUserQuestion}
          title={t("escalate.title")}
          description={t("escalate.description")}
        >
          {data.escalations.length ? (
            <ul className="divide-y divide-border border border-border">
              {data.escalations.map((e) => (
                <li key={`${e.sender.id}-${e.created_at}`} className="space-y-1 p-3 text-sm">
                  <p className="text-muted-foreground">
                    {t(e.to_me ? "escalate.askedYou" : "escalate.asked", {
                      sender: e.sender.name,
                      expert: e.expert.name,
                    })}
                    {" · "}
                    {formatDay(locale, e.created_at)}
                  </p>
                  <p className="break-words text-foreground">{e.question}</p>
                </li>
              ))}
            </ul>
          ) : null}
          {data.pending && data.can_decide.allowed ? (
            <AskForm entityId={entityId} />
          ) : (
            <EmptyNote icon={IconUserQuestion}>
              {data.pending ? data.can_decide.detail : t("escalate.closed")}
            </EmptyNote>
          )}
        </SupportSection>
      )}
    </Loaded>
  );
}
