"use client";

import { useTranslations } from "next-intl";

import { HgIcon } from "@/components/hg-icon";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { INTENT_ICON, type ContributeIntent } from "@/lib/contribute-intent";

interface ContributeIntentNoteProps {
  intent: ContributeIntent;
  /** The field the form scrolled to; null when the intent has no single field. */
  targetFieldKey: string | null;
  onJump: (fieldKey: string) => void;
}

/**
 * Says what a visitor from the public record page came to add, and where in
 * this form it goes. Shown above the form when the URL carries `?intent=`.
 */
export function ContributeIntentNote({ intent, targetFieldKey, onJump }: ContributeIntentNoteProps) {
  const t = useTranslations("contributeIntent");
  return (
    <Alert className="border-primary/40 bg-primary/5">
      <HgIcon name={INTENT_ICON[intent]} className="size-4 text-primary" aria-hidden />
      <AlertTitle>{t(`${intent}.title`)}</AlertTitle>
      <AlertDescription className="space-y-2">
        <p>{t(`${intent}.body`)}</p>
        {targetFieldKey ? (
          <button
            type="button"
            onClick={() => onJump(targetFieldKey)}
            className="text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            {t("jump")}
          </button>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}
