"use client";

import { useCallback, useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Check, ChevronDown, ChevronUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface FlowQuestion {
  key: string;
  /** Section the question belongs to, shown above it. */
  sectionLabel: string;
  content: ReactNode;
  required?: boolean;
  answered?: boolean;
  /** Plain-text answer field: Enter adds a new line, Ctrl/Cmd + Enter moves on. */
  multiline?: boolean;
}

interface QuestionFlowProps {
  questions: FlowQuestion[];
  index: number;
  onIndexChange: (index: number) => void;
  /** Check the current question before moving forward; return false to stay. */
  canAdvance: (key: string) => boolean;
  onSubmit: () => void;
  submitLabel: ReactNode;
  submitDisabled?: boolean;
  /** Extra controls for the footer's start (e.g. Clear). */
  footerStart?: ReactNode;
  className?: string;
}

const EDITABLE_SELECTOR =
  "input, textarea, select, [contenteditable='true'], [role='combobox'], [role='listbox'], [role='option']";

/**
 * Shows a contribute form one question at a time: section label, numbered
 * question, OK (or Enter) to move on, a progress line and up/down arrows.
 * It only arranges what it is given; the form owns values, validation and
 * submission.
 */
export function QuestionFlow({
  questions,
  index,
  onIndexChange,
  canAdvance,
  onSubmit,
  submitLabel,
  submitDisabled = false,
  footerStart,
  className,
}: QuestionFlowProps) {
  const t = useTranslations("contribute.questionFlow");
  const reduceMotion = useReducedMotion();
  const questionRef = useRef<HTMLDivElement>(null);
  const skipFirstFocus = useRef(true);

  const total = questions.length;
  const safeIndex = Math.min(Math.max(index, 0), Math.max(total - 1, 0));
  const current = questions[safeIndex];
  const isLast = safeIndex === total - 1;
  const percent = total > 0 ? Math.round((safeIndex / total) * 100) : 0;

  const goBack = useCallback(() => {
    if (safeIndex > 0) onIndexChange(safeIndex - 1);
  }, [safeIndex, onIndexChange]);

  const advance = useCallback(() => {
    if (!current) return;
    if (!canAdvance(current.key)) return;
    if (isLast) {
      if (!submitDisabled) onSubmit();
      return;
    }
    onIndexChange(safeIndex + 1);
  }, [current, canAdvance, isLast, submitDisabled, onSubmit, onIndexChange, safeIndex]);

  // Move focus into each new question so typing (or a letter key) answers it.
  // Not on first render: opening the page should not grab focus or scroll.
  useEffect(() => {
    if (skipFirstFocus.current) {
      skipFirstFocus.current = false;
      return;
    }
    const handle = window.setTimeout(() => {
      const root = questionRef.current;
      if (!root) return;
      const target =
        root.querySelector<HTMLElement>(
          "input:not([type='hidden']):not([disabled]), textarea:not([disabled]), [role='combobox']"
        ) ?? root.querySelector<HTMLElement>("[data-choice-letter]:not([disabled])");
      (target ?? root).focus({ preventScroll: true });
    }, reduceMotion ? 0 : 220);
    return () => window.clearTimeout(handle);
  }, [safeIndex, reduceMotion]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing) return;
    const target = e.target as HTMLElement;
    const inEditable = Boolean(target.closest(EDITABLE_SELECTOR));
    const inOpenWidget =
      target.getAttribute("aria-expanded") === "true" ||
      Boolean(target.closest("[role='listbox'], [role='dialog']"));

    if (e.key === "Enter" && !e.shiftKey && !e.altKey) {
      if (inOpenWidget) return;
      if (target.tagName === "TEXTAREA" && !(e.ctrlKey || e.metaKey)) return;
      // Let buttons and links act on Enter themselves, except the answer cards.
      if ((target.tagName === "BUTTON" || target.tagName === "A") && !target.dataset.choiceLetter) {
        return;
      }
      if (target.getAttribute("role") === "combobox") return;
      e.preventDefault();
      advance();
      return;
    }

    if (
      !inEditable &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      e.key.length === 1 &&
      /[a-z]/i.test(e.key)
    ) {
      const card = questionRef.current?.querySelector<HTMLButtonElement>(
        `[data-choice-letter="${e.key.toUpperCase()}"]:not([disabled])`
      );
      if (card) {
        e.preventDefault();
        card.click();
        card.focus({ preventScroll: true });
      }
    }
  };

  if (!current) return null;

  const isSkip = !isLast && !current.answered && !current.required;
  const okLabel = isSkip ? (
      <>
        {t("skip")}
        <ArrowRight aria-hidden className="h-4 w-4" />
      </>
    ) : (
      <>
        {t("ok")}
        <Check aria-hidden className="h-4 w-4" />
      </>
    );

  return (
    <div
      className={cn("border border-border bg-card", className)}
      onKeyDown={onKeyDown}
    >
      <div className="h-1 w-full bg-muted" aria-hidden>
        <div
          className="h-full bg-primary transition-[width] duration-300"
          style={{ width: `${percent}%` }}
        />
      </div>

      <div className="flex min-h-[22rem] flex-col justify-center px-5 py-10 md:px-12 md:py-14">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={current.key}
            initial={reduceMotion ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -16 }}
            transition={{ duration: reduceMotion ? 0 : 0.2 }}
          >
            <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-primary">
              {current.sectionLabel}
            </p>
            <div className="flex gap-3">
              <span
                className="inline-flex h-[2.0625rem] shrink-0 items-center gap-1 self-start font-mono text-sm text-primary md:h-[2.578rem]"
                aria-label={t("questionNumber", { number: safeIndex + 1 })}
              >
                {safeIndex + 1}
                <ArrowRight aria-hidden className="h-3.5 w-3.5" />
              </span>
              <div
                ref={questionRef}
                tabIndex={-1}
                className="min-w-0 flex-1 outline-none"
                data-question-key={current.key}
              >
                {current.content}
              </div>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-2 pl-8">
              <Button
                type="button"
                onClick={advance}
                disabled={isLast && submitDisabled}
                variant={isSkip ? "outline" : "default"}
                className="min-w-24"
                // Page translators turn "OK" into the wrong word (often "Skip").
                translate="no"
              >
                {isLast ? submitLabel : okLabel}
              </Button>
              {!isLast || !submitDisabled ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={advance}
                  className="gap-1 text-xs font-normal text-muted-foreground"
                  translate="no"
                >
                  {t("press")}{" "}
                  <kbd className="border border-border bg-muted px-1.5 py-0.5 font-sans text-[11px] font-semibold text-foreground">
                    {current.multiline ? t("ctrlEnterKey") : t("enterKey")}
                  </kbd>
                </Button>
              ) : null}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3">
        <div className="flex items-center gap-2">{footerStart}</div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-muted-foreground" aria-live="polite">
            {t("progress", { percent, current: safeIndex + 1, total })}
          </span>
          <div className="flex">
            <Button
              type="button"
              size="icon"
              variant="outline"
              onClick={goBack}
              disabled={safeIndex === 0}
              aria-label={t("previous")}
            >
              <ChevronUp aria-hidden className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="outline"
              onClick={advance}
              disabled={isLast}
              aria-label={t("next")}
              className="-ml-px"
            >
              <ChevronDown aria-hidden className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
