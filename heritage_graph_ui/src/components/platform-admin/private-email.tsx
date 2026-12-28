"use client";

import { IconCheck, IconCopy, IconEye, IconEyeOff, IconMail } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { maskEmail } from "@/lib/platform-admin";

/** An address that stays masked until someone asks to see it. */
export function PrivateEmail({ email }: { email: string }) {
  const t = useTranslations("platformAdmin");
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!email) return <p className="text-sm text-muted-foreground">{t("noEmail")}</p>;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(email);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(t("copyFailed"));
    }
  };

  return (
    <div className="flex items-center gap-1 border border-border bg-muted/50 py-1 pr-1 pl-3">
      <IconMail aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 px-1.5 text-sm break-all" aria-live="polite">
        {shown ? email : maskEmail(email)}
      </span>
      {shown ? (
        <Button type="button" variant="ghost" size="icon" onClick={copy} aria-label={copied ? t("copied") : t("copyEmail")}>
          {copied ? <IconCheck aria-hidden className="size-4 text-success" /> : <IconCopy aria-hidden className="size-4" />}
        </Button>
      ) : null}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={() => setShown((value) => !value)}
        aria-label={shown ? t("hideEmail") : t("showEmail")}
      >
        {shown ? <IconEyeOff aria-hidden className="size-4" /> : <IconEye aria-hidden className="size-4" />}
      </Button>
    </div>
  );
}
