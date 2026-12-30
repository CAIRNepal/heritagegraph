"use client";

import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

export interface ChoiceOption {
  value: string;
  label: string;
}

interface ChoiceCardsProps {
  /** Id of the question label, so screen readers announce the group by it. */
  labelledBy: string;
  options: readonly ChoiceOption[];
  selected: string[];
  onToggle: (value: string) => void;
  multiple?: boolean;
  disabled?: boolean;
  hasError?: boolean;
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * Lettered answer cards for one question of the contribute form. Each card
 * carries `data-choice-letter`, which the question flow uses for its
 * letter-key shortcut; options past Z are still clickable, just unlettered.
 */
export function ChoiceCards({
  labelledBy,
  options,
  selected,
  onToggle,
  multiple = false,
  disabled = false,
  hasError = false,
}: ChoiceCardsProps) {
  const t = useTranslations("contribute.questionFlow");

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        {multiple ? `${t("chooseMany")} ` : ""}
        {t("letterHint")}
      </p>
      <div
        role={multiple ? "group" : "radiogroup"}
        aria-labelledby={labelledBy}
        className="grid gap-2"
      >
        {options.map((opt, i) => {
          const letter = LETTERS[i];
          const isSelected = selected.includes(opt.value);
          return (
            <button
              key={opt.value}
              type="button"
              role={multiple ? "checkbox" : "radio"}
              aria-checked={isSelected}
              data-choice-letter={letter}
              disabled={disabled}
              onClick={() => onToggle(opt.value)}
              className={cn(
                "flex w-full items-center gap-3 border px-3 py-2.5 text-left text-base transition-colors",
                "outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
                "disabled:cursor-not-allowed disabled:opacity-50",
                isSelected
                  ? "border-primary bg-primary/10 text-foreground"
                  : "border-border bg-card hover:border-primary/50 hover:bg-accent",
                hasError && !isSelected && "border-destructive/40"
              )}
            >
              {letter ? (
                <span
                  aria-hidden
                  className={cn(
                    "flex h-6 w-6 shrink-0 items-center justify-center border font-mono text-xs",
                    isSelected
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground"
                  )}
                >
                  {letter}
                </span>
              ) : (
                <span aria-hidden className="h-6 w-6 shrink-0" />
              )}
              <span className="min-w-0 flex-1">{opt.label}</span>
              {isSelected ? (
                <Check aria-hidden className="h-4 w-4 shrink-0 text-primary" />
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
