import { useTranslations } from "next-intl";

import { HgIcon, type HgIconName } from "@/components/hg-icon";
import {
  progressSteps,
  type StepKey,
  type StepState,
} from "@/lib/contribution-stage";
import type { ContributionStage } from "@/lib/types/contribution";
import { cn } from "@/lib/utils";

interface ProgressTimelineProps {
  stage: ContributionStage;
  /** `full` for a contribution's page; `compact` for a row in a list. */
  variant?: "full" | "compact";
  className?: string;
}

const STEP_ICON: Record<StepKey, HgIconName> = {
  received: "upload",
  review: "search",
  published: "heritage-site",
};

const MARKER: Record<StepState, string> = {
  done: "border-success bg-success text-success-foreground",
  current: "border-secondary-foreground bg-secondary text-secondary-foreground",
  action: "border-warning bg-warning-soft text-warning-on-soft",
  stopped: "border-destructive bg-destructive/10 text-destructive",
  upcoming: "border-dashed border-border bg-card text-muted-foreground",
};

const BAR: Record<StepState, string> = {
  done: "bg-success",
  current: "bg-secondary-foreground",
  action: "bg-warning",
  stopped: "bg-destructive",
  upcoming: "bg-border",
};

/**
 * Received, review, published: where a contribution is now. Every state is an
 * icon and a word, so it reads without colour. Renders nothing when the stage
 * says nothing reliable about progress.
 */
export function ProgressTimeline({
  stage,
  variant = "full",
  className,
}: ProgressTimelineProps) {
  const t = useTranslations("myContributions");
  const steps = progressSteps(stage);
  if (steps.length === 0) return null;

  if (variant === "compact") {
    return (
      <div className={cn("flex items-center gap-1", className)}>
        <span className="sr-only">
          {steps
            .map((s) => `${t(`steps.${s.key}`)}: ${t(`stepState.${s.state}`)}`)
            .join(", ")}
        </span>
        {steps.map((s) => (
          <span key={s.key} aria-hidden className={cn("h-1 flex-1", BAR[s.state])} />
        ))}
      </div>
    );
  }

  return (
    <ol aria-label={t("detail.progress")} className={cn("grid grid-cols-3", className)}>
      {steps.map((step, i) => {
        const now = step.state === "current" || step.state === "action";
        return (
          <li
            key={step.key}
            aria-current={now ? "step" : undefined}
            className="relative flex flex-col items-center gap-2 px-2 text-center"
          >
            {i > 0 ? (
              <span
                aria-hidden
                className={cn(
                  "absolute top-6 right-1/2 h-px w-full",
                  steps[i - 1].state === "done" && step.state !== "upcoming"
                    ? "bg-success"
                    : "bg-border",
                )}
              />
            ) : null}
            <span
              aria-hidden
              className={cn(
                "relative z-10 flex size-12 items-center justify-center border-2",
                MARKER[step.state],
              )}
            >
              <HgIcon name={STEP_ICON[step.key]} className="size-5" />
            </span>
            <span className={cn("text-sm", now ? "font-semibold" : "font-medium")}>
              {t(`steps.${step.key}`)}
            </span>
            <span
              className={cn(
                "text-xs",
                step.state === "action" ? "font-medium text-warning-on-soft" : "text-muted-foreground",
              )}
            >
              {t(`stepState.${step.state}`)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
