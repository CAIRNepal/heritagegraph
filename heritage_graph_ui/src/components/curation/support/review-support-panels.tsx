"use client";

import { ClaimChecklist } from "./claim-checklist";
import { EscalationPanel } from "./escalation-panel";
import { FollowPanel } from "./follow-panel";
import { InterestPanel } from "./interest-panel";
import { BlindReviewNotice, SettlementPanel } from "./settlement-panel";
import { useSupportSummary } from "./support-api";
import { Loaded } from "./support-shell";

interface PanelProps {
  entityId: string;
}

/** What changes who may decide: always in view. Nothing until there is news. */
export function ReviewNotices({ entityId }: PanelProps) {
  const { load } = useSupportSummary(entityId);
  if (load.status !== "ready" || !(load.data.settlement || load.data.blind.first_review_hidden)) return null;
  return (
    <div className="space-y-4">
      <BlindReviewNotice entityId={entityId} />
      <SettlementPanel entityId={entityId} />
    </div>
  );
}

/** The reviewer's own ticks; only while the record is waiting for a decision. */
export function ReviewChecklist({ entityId }: PanelProps) {
  const { load } = useSupportSummary(entityId);
  return load.status === "ready" && load.data.pending ? <ClaimChecklist entityId={entityId} /> : null;
}

/** Asking someone else, stepping aside, and following a published record. */
export function ReviewPeople({ entityId }: PanelProps) {
  const { load, retry } = useSupportSummary(entityId);
  return (
    <Loaded load={load} retry={retry}>
      {(data) => (
        <div className="space-y-4">
          {data.pending ? <EscalationPanel entityId={entityId} /> : <FollowPanel entityId={entityId} />}
          <InterestPanel entityId={entityId} />
        </div>
      )}
    </Loaded>
  );
}
