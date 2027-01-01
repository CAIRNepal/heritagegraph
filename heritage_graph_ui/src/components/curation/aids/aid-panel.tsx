"use client";

import { IconAlertTriangle, IconLock, IconRefresh, type Icon } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import { useReviewAid } from "./use-review-aid";

export interface AidProps {
  entityId: string;
}

interface AidFrameProps {
  title: string;
  icon: Icon;
  hint?: string;
  className?: string;
  children: ReactNode;
}

export function AidFrame({ title, icon: TitleIcon, hint, className, children }: AidFrameProps) {
  return (
    <section aria-label={title} className={cn("min-w-0 border border-border bg-card", className)}>
      <header className="flex items-start gap-3 border-b border-border p-4">
        <TitleIcon className="mt-1 size-5 shrink-0 text-brand-teal dark:text-muted-foreground" aria-hidden />
        <div className="min-w-0">
          <h3 className="font-serif text-xl font-semibold text-foreground">{title}</h3>
          {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
        </div>
      </header>
      <div className="p-4 text-sm text-foreground [overflow-wrap:anywhere]">{children}</div>
    </section>
  );
}

interface AidPanelProps<T> extends AidProps, Omit<AidFrameProps, "children"> {
  aid: string;
  children: (data: T) => ReactNode;
}

/** Loads one aid and shows nothing when the server has nothing to say. */
export function AidPanel<T extends { show: boolean }>({
  entityId,
  aid,
  children,
  ...frame
}: AidPanelProps<T>) {
  const t = useTranslations("reviewAids.state");
  const { data, status, retry } = useReviewAid<T>(entityId, aid);

  if (status === "ready" && !data?.show) return null;

  return (
    <AidFrame {...frame}>
      {status === "loading" ? (
        <div role="status" aria-label={t("loading")} className="space-y-2">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      ) : status === "forbidden" ? (
        <p className="flex items-center gap-2 text-muted-foreground">
          <IconLock className="size-4 shrink-0" aria-hidden />
          {t("forbidden")}
        </p>
      ) : status === "error" || !data ? (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <IconAlertTriangle className="size-4 shrink-0 text-destructive" aria-hidden />
          <span>{t("error")}</span>
          <Button type="button" variant="outline" size="sm" onClick={retry}>
            <IconRefresh className="size-4" aria-hidden />
            {t("retry")}
          </Button>
        </div>
      ) : (
        children(data)
      )}
    </AidFrame>
  );
}

export function AidTag({ children, tone }: { children: ReactNode; tone?: "warning" }) {
  return (
    <span
      className={cn(
        "inline-block border border-border px-2 py-0.5 text-xs",
        tone === "warning" ? "bg-warning-soft text-warning-on-soft" : "bg-muted text-foreground",
      )}
    >
      {children}
    </span>
  );
}
