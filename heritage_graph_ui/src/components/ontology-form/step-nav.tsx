"use client";

import { cn } from "@/lib/utils";

export function StepNav({
  sections,
  currentStep,
  onStepClick,
  sectionProgress,
}: {
  sections: { key: string; label: string }[];
  currentStep: number;
  onStepClick: (idx: number) => void;
  sectionProgress: Record<
    string,
    { filled: number; total: number; requiredOk: boolean }
  >;
}) {
  return (
    <nav
      className="flex items-center gap-1 overflow-x-auto pb-2"
      aria-label="Form sections"
    >
      {sections.map((section, idx) => {
        const progress = sectionProgress[section.key];
        const isCurrent = idx === currentStep;
        const isComplete =
          progress?.filled === progress?.total && progress?.total > 0;
        const hasRequiredMissing = !progress?.requiredOk;
        // Amber warning has lower priority than current-step / complete styling
        // so the active section stays blue and finished sections stay green.
        const warnRequired = !isCurrent && !isComplete && hasRequiredMissing;

        return (
          <button
            key={section.key}
            type="button"
            onClick={() => onStepClick(idx)}
            aria-current={isCurrent ? "step" : undefined}
            aria-label={
              warnRequired
                ? `${section.label} — required fields missing`
                : isComplete
                  ? `${section.label} — complete`
                  : section.label
            }
            className={cn(
              "flex items-center gap-2 px-3 py-2 text-sm font-medium whitespace-nowrap transition-all",
              isCurrent
                ? "bg-primary text-primary-foreground"
                : isComplete
                  ? "bg-success/10 text-success"
                  : warnRequired
                    ? "bg-warning-soft text-warning ring-1 ring-warning"
                    : "bg-muted/50 text-muted-foreground hover:bg-muted"
            )}
          >
            <span
              className={cn(
                "flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-bold shrink-0",
                isCurrent
                  ? "bg-hero-foreground/20 text-hero-foreground"
                  : isComplete
                    ? "bg-success text-success-foreground"
                    : warnRequired
                      ? "bg-warning text-background"
                      : "bg-muted-foreground/20 text-muted-foreground"
              )}
            >
              {isComplete ? "✓" : warnRequired ? "!" : idx + 1}
            </span>
            <span className="hidden sm:inline">{section.label}</span>
            <span
              className="sm:hidden max-w-[5.5rem] truncate text-[11px] leading-tight text-left"
              title={section.label}
            >
              {section.label.split(/\s+/)[0] || section.label.slice(0, 10)}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
