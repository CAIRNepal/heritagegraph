"use client";

import { useSession } from "next-auth/react";
import { useCallback, useEffect, useRef, useState } from "react";

import { asStage } from "@/lib/contribution-stage";
import { fetchMyWork } from "@/lib/my-work-api";
import {
  clearOntologyFormDraft,
  listOntologyFormDrafts,
  type SavedOntologyFormDraft,
} from "@/lib/ontology/form-drafts";
import type { ContributionStage, MyWorkItem, TypicalWait } from "@/lib/types/contribution";

/** How many contributions each group shows before linking to the full list. */
export const SHOWN = 3;
/** The most the endpoint returns at once; for most people it is their whole history. */
const PAGE_SIZE = 50;

const GROUP_STAGES = {
  sentBack: ["needs_you"],
  drafts: ["draft"],
  inReview: ["in_review", "processing"],
  published: ["published"],
} as const satisfies Record<string, readonly ContributionStage[]>;

type GroupKey = keyof typeof GROUP_STAGES;

export interface WorkGroup {
  /** The newest few. */
  items: MyWorkItem[];
  /** How many there are in all. */
  total: number;
}

export interface WorkSummary {
  groups: Record<GroupKey, WorkGroup>;
  /** Everything the contributor ever sent, whatever became of it. */
  total: number;
  notAccepted: number;
  wait: TypicalWait | null;
}

/**
 * The newest few of each group with real totals. One request covers most people;
 * a group whose newest items sit beyond that page is asked for by stage, so work
 * a reviewer sent back is never missed.
 */
export async function loadWorkSummary(token: string): Promise<WorkSummary> {
  const first = await fetchMyWork(token, { page: 1, pageSize: PAGE_SIZE });
  const count = (stages: readonly ContributionStage[]) =>
    stages.reduce((n, stage) => n + (first.stage_counts[stage] ?? 0), 0);

  const group = async (key: GroupKey): Promise<WorkGroup> => {
    const stages: readonly ContributionStage[] = GROUP_STAGES[key];
    const total = count(stages);
    const items = first.results.filter((i) => stages.includes(asStage(i.stage))).slice(0, SHOWN);
    if (items.length >= Math.min(SHOWN, total)) return { items, total };
    const page = await fetchMyWork(token, { page: 1, pageSize: SHOWN, stages });
    return { items: page.results, total };
  };

  const [sentBack, drafts, inReview, published] = await Promise.all([
    group("sentBack"),
    group("drafts"),
    group("inReview"),
    group("published"),
  ]);
  return {
    groups: { sentBack, drafts, inReview, published },
    total: first.count,
    notAccepted: count(["not_accepted"]),
    wait: first.typical_wait ?? null,
  };
}

export interface YourWork {
  status: "loading" | "error" | "ready";
  summary: WorkSummary | null;
  /** Unsent forms saved in this browser. */
  localDrafts: SavedOntologyFormDraft[];
  retry: () => void;
  discardDraft: (storageKey: string) => Promise<void>;
}

export function useYourWork(): YourWork {
  const { data: session } = useSession();
  const token = session?.accessToken;
  // The same identity the forms save their drafts under.
  const userKey = session?.user?.email || session?.user?.name || "";

  const [status, setStatus] = useState<YourWork["status"]>("loading");
  const [summary, setSummary] = useState<WorkSummary | null>(null);
  const [localDrafts, setLocalDrafts] = useState<SavedOntologyFormDraft[]>([]);
  const [draftsRead, setDraftsRead] = useState(false);

  // A background token refresh must not blank the section, so only signing in reloads it.
  const tokenRef = useRef(token);
  tokenRef.current = token;
  const signedIn = Boolean(token);
  const request = useRef(0);

  const load = useCallback(async () => {
    if (!tokenRef.current) return;
    const id = ++request.current;
    setStatus("loading");
    try {
      const next = await loadWorkSummary(tokenRef.current);
      if (id !== request.current) return;
      setSummary(next);
      setStatus("ready");
    } catch {
      if (id === request.current) setStatus("error");
    }
  }, []);

  useEffect(() => {
    if (signedIn) void load();
    return () => {
      request.current += 1;
    };
  }, [signedIn, load]);

  useEffect(() => {
    let cancelled = false;
    void listOntologyFormDrafts(userKey).then((drafts) => {
      if (cancelled) return;
      setLocalDrafts(drafts);
      setDraftsRead(true);
    });
    return () => {
      cancelled = true;
    };
  }, [userKey]);

  const discardDraft = useCallback(async (storageKey: string) => {
    await clearOntologyFormDraft(storageKey);
    setLocalDrafts((prev) => prev.filter((d) => d.storageKey !== storageKey));
  }, []);

  return {
    status: status === "ready" && !draftsRead ? "loading" : status,
    summary,
    localDrafts,
    retry: () => void load(),
    discardDraft,
  };
}
