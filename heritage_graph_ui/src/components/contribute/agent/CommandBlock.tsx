"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";

interface CommandBlockProps {
  command: string;
  label: string;
}

/** A copyable, never-translated command with accessible copied feedback. */
export function CommandBlock({ command, label }: CommandBlockProps) {
  const t = useTranslations("agentContribute.install");
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setState("copied");
    } catch {
      setState("failed");
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 2500);
  }

  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="flex items-stretch gap-2">
        <code
          className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap border border-border bg-muted px-3 py-2 font-mono text-sm text-foreground"
          translate="no"
          tabIndex={0}
          aria-label={label}
        >
          {command}
        </code>
        <Button type="button" variant="outline" onClick={() => void copy()}>
          {state === "copied" ? (
            <Check className="size-4" aria-hidden />
          ) : (
            <Copy className="size-4" aria-hidden />
          )}
          {state === "copied" ? t("copied") : t("copy")}
        </Button>
      </div>
      <p className="min-h-4 text-xs text-muted-foreground" role="status" aria-live="polite">
        {state === "copied" ? t("copied") : state === "failed" ? t("copyFailed") : ""}
      </p>
    </div>
  );
}
