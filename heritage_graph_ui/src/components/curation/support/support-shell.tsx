"use client";

import { IconAlertTriangle, IconLock, IconRefresh, type Icon } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useId } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import type { LoadState } from "./support-api";

interface SupportSectionProps {
  icon: Icon;
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
}

export function SupportSection({
  icon: SectionIcon,
  title,
  description,
  children,
  className,
}: SupportSectionProps) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn("border border-border bg-card", className)}>
      <header className="flex items-start gap-3 border-b border-border p-4">
        <span
          aria-hidden
          className="flex size-10 shrink-0 items-center justify-center border border-border bg-secondary text-secondary-foreground"
        >
          <SectionIcon className="size-5" />
        </span>
        <div className="min-w-0">
          <h2 id={id} className="font-serif text-xl font-semibold leading-tight text-foreground">
            {title}
          </h2>
          {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
        </div>
      </header>
      <div className="space-y-4 p-4">{children}</div>
    </section>
  );
}

interface LoadedProps<T> {
  load: LoadState<T>;
  retry: () => void;
  children: (data: T) => React.ReactNode;
}

/** The loading, error and forbidden states every panel shares. */
export function Loaded<T>({ load, retry, children }: LoadedProps<T>) {
  const t = useTranslations("reviewSupport");
  if (load.status === "ready") return <>{children(load.data)}</>;
  if (load.status === "loading") {
    return (
      <div role="status" className="space-y-2 border border-border bg-card p-4">
        <span className="sr-only">{t("loading")}</span>
        <Skeleton className="h-5 w-2/5 motion-reduce:animate-none" />
        <Skeleton className="h-4 w-4/5 motion-reduce:animate-none" />
        <Skeleton className="h-11 w-40 motion-reduce:animate-none" />
      </div>
    );
  }
  const forbidden = load.status === "forbidden";
  const StateIcon = forbidden ? IconLock : IconAlertTriangle;
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 border border-border bg-card p-4">
      <StateIcon aria-hidden className="size-5 text-muted-foreground" />
      <p className="min-w-0 flex-1 text-sm text-foreground">
        {forbidden ? t("forbidden") : load.message}
      </p>
      {forbidden ? null : (
        <Button type="button" variant="outline" className="h-11" onClick={retry}>
          <IconRefresh aria-hidden className="size-4" />
          {t("retry")}
        </Button>
      )}
    </div>
  );
}

export function ActionError({ message }: { message: string | null }) {
  return message ? (
    <p role="alert" className="border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
      {message}
    </p>
  ) : null;
}

export function EmptyNote({ icon: NoteIcon, children }: { icon: Icon; children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-2 border border-dashed border-border p-3 text-sm text-muted-foreground">
      <NoteIcon aria-hidden className="size-4 shrink-0" />
      {children}
    </p>
  );
}
