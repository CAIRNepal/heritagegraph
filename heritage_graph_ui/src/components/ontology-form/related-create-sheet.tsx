"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

interface RelatedCreateSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Contributor-facing name of the record type being created, e.g. "Making or building". */
  relatedLabel: string;
  /** Contributor-facing name of the contribution in progress, e.g. "building or temple". */
  hostLabel: string;
  /** The embedded create form. */
  children: ReactNode;
}

/**
 * Side drawer that holds the form for a related record ("Create new
 * Production Event") so the contribution in progress stays open behind it.
 * Submitting links the new record and closes the drawer; closing it without
 * submitting leaves the main form as it was.
 */
export function RelatedCreateSheet({
  open,
  onOpenChange,
  relatedLabel,
  hostLabel,
  children,
}: RelatedCreateSheetProps) {
  const t = useTranslations("contribute.relatedCreate");
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="field-scope flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl"
      >
        <SheetHeader className="shrink-0 border-b border-border px-6 py-4">
          <SheetTitle>{t("title", { type: relatedLabel })}</SheetTitle>
          <SheetDescription>{t("description", { host: hostLabel })}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-6 pt-4 sm:px-4">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
