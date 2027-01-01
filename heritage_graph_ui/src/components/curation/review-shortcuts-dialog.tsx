"use client";

import { useTranslations } from "next-intl";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";

const SHORTCUTS = [
  { action: "next", keys: ["J", "Down"] },
  { action: "previous", keys: ["K", "Up"] },
  { action: "open", keys: ["Enter"] },
  { action: "select", keys: ["X"] },
  { action: "search", keys: ["/"] },
  { action: "help", keys: ["?"] },
] as const;

interface ReviewShortcutsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  enabled: boolean;
  onEnabledChange: (enabled: boolean) => void;
}

export function ReviewShortcutsDialog({ open, onOpenChange, enabled, onEnabledChange }: ReviewShortcutsDialogProps) {
  const t = useTranslations("reviewWorkspace.shortcuts");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <dl className="divide-y divide-border border-y border-border">
          {SHORTCUTS.map(({ action, keys }) => (
            <div key={action} className="flex items-center justify-between gap-4 py-2.5 text-sm">
              <dt>{t(action)}</dt>
              <dd className="flex gap-1.5">
                {keys.map((key) => (
                  <kbd
                    key={key}
                    className="inline-flex h-7 min-w-7 items-center justify-center border border-border bg-muted px-2 font-mono text-xs"
                  >
                    {key}
                  </kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
        <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4 text-sm">
          {t("toggle")}
          <Switch checked={enabled} onCheckedChange={onEnabledChange} />
        </label>
      </DialogContent>
    </Dialog>
  );
}
