"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { CheckCheck, CircleCheck, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import type { BulkProgress, BulkResult } from "@/hooks/use-bulk-approve";
import type { ModerationQueueItem } from "@/lib/dataset-submission/types";

const recordCount = (items: ModerationQueueItem[]) => items.reduce((n, i) => n + (i.subject_count ?? 0), 0);

interface BulkApproveBarProps {
  selected: ModerationQueueItem[];
  progress: BulkProgress | null;
  onApprove: () => void;
  onClear: () => void;
  onStop: () => void;
}

/** What is selected and the one action on it; turns into the progress of the run. */
export function BulkApproveBar({ selected, progress, onApprove, onClear, onStop }: BulkApproveBarProps) {
  const t = useTranslations("datasetModeration.bulk");
  const [confirming, setConfirming] = useState(false);
  if (selected.length === 0 && !progress) return null;

  // The extra right padding keeps the actions clear of the floating chat button.
  return (
    <section
      aria-label={t("region")}
      className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border border-primary bg-card p-3 pr-18 sm:pl-4 md:pr-12 2xl:pr-4"
    >
      {progress ? (
        <>
          <div className="flex min-w-0 flex-1 basis-64 flex-col gap-2">
            <p className="flex min-w-0 gap-2 text-sm" aria-live="polite">
              <span className="shrink-0 font-medium tabular-nums">
                {t("progress", { current: progress.current, total: progress.total })}
              </span>
              <span className="truncate text-muted-foreground">{progress.title}</span>
            </p>
            <Progress
              value={((progress.current - 1) / progress.total) * 100}
              aria-label={t("progress", { current: progress.current, total: progress.total })}
            />
            <p className="text-sm text-muted-foreground">{t("keepOpen")}</p>
          </div>
          <Button type="button" variant="outline" className="h-11" disabled={progress.stopping} onClick={onStop}>
            {progress.stopping ? t("stopping") : t("stop")}
          </Button>
        </>
      ) : (
        <>
          <p className="text-sm" aria-live="polite">
            <span className="font-medium tabular-nums">{t("selected", { count: selected.length })}</span>
            <span className="text-muted-foreground tabular-nums">
              {", "}
              {t("records", { count: recordCount(selected) })}
            </span>
          </p>
          <div className="flex flex-1 gap-3 sm:flex-none">
            <Button type="button" variant="outline" className="h-11" onClick={onClear}>
              {t("clear")}
            </Button>
            <Button type="button" className="h-11 flex-1" onClick={() => setConfirming(true)}>
              <CheckCheck data-icon="inline-start" aria-hidden />
              {t("approve")}
            </Button>
          </div>
        </>
      )}
      {confirming ? (
        <ConfirmBulkApprove
          items={selected}
          onClose={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            onApprove();
          }}
        />
      ) : null}
    </section>
  );
}

interface ConfirmBulkApproveProps {
  items: ModerationQueueItem[];
  onClose: () => void;
  onConfirm: () => void;
}

/** Mounted per opening, so the acknowledgement never carries over to another selection. */
function ConfirmBulkApprove({ items, onClose, onConfirm }: ConfirmBulkApproveProps) {
  const t = useTranslations("datasetModeration.bulk");
  const tCommon = useTranslations("datasetModeration");
  const ackId = useId();
  const [acknowledged, setAcknowledged] = useState(false);
  const updating = items.filter((i) => i.needs_acknowledgement).length;
  const retried = items.filter((i) => i.status === "IMPORT_FAILED").length;

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent className="field-scope">
        <AlertDialogHeader>
          <AlertDialogTitle>{t("confirmTitle", { count: items.length })}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("confirmBody", { records: recordCount(items) })}
            {retried ? ` ${t("confirmRetry", { count: retried })}` : null}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {updating ? (
          <div className="flex items-start gap-3 border border-border p-3">
            <Checkbox
              id={ackId}
              className="mt-0.5"
              checked={acknowledged}
              onCheckedChange={(v) => setAcknowledged(v === true)}
            />
            <Label htmlFor={ackId} className="leading-normal">
              {t("acknowledge", { count: updating })}
            </Label>
          </div>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel>{tCommon("cancel")}</AlertDialogCancel>
          <AlertDialogAction disabled={updating > 0 && !acknowledged} onClick={onConfirm}>
            {t("approve")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

interface BulkApproveResultProps {
  result: BulkResult;
  onDismiss: () => void;
}

export function BulkApproveResult({ result, onDismiss }: BulkApproveResultProps) {
  const t = useTranslations("datasetModeration.bulk");
  const tErrors = useTranslations("datasetModeration");
  const { published, queued, failures, skipped } = result;
  // The run ends at the bottom bar, possibly far below this summary.
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, [result]);
  return (
    <Alert ref={ref} tabIndex={-1} className="scroll-mt-24 outline-none">
      {failures.length ? <TriangleAlert aria-hidden /> : <CircleCheck aria-hidden />}
      <AlertTitle>{t("doneTitle", { count: published + queued })}</AlertTitle>
      <AlertDescription>
        {published ? <p>{t("donePublished", { count: published })}</p> : null}
        {queued ? <p>{t("doneQueued", { count: queued })}</p> : null}
        {skipped.length ? <p>{t("doneSkipped", { count: skipped.length })}</p> : null}
        {failures.length ? (
          <>
            <p>{t("doneFailed", { count: failures.length })}</p>
            <ul className="flex max-h-60 flex-col gap-1 overflow-y-auto">
              {failures.map(({ item, messageKey }) => (
                <li key={item.id}>
                  <Link href={`/moderation/${item.id}`} className="font-medium text-foreground underline">
                    {item.title}
                  </Link>
                  {": "}
                  {tErrors(messageKey)}
                </li>
              ))}
            </ul>
          </>
        ) : null}
        <Button type="button" variant="outline" size="sm" className="mt-2" onClick={onDismiss}>
          {t("dismiss")}
        </Button>
      </AlertDescription>
    </Alert>
  );
}
