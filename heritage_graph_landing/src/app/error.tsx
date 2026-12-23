"use client";

import Link from "next/link";
import { useEffect } from "react";

import { useT } from "@/lib/use-t";

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

/** Shown when a page fails to load its data (for example the backend is unreachable). */
export default function ErrorPage({ error, reset }: ErrorPageProps) {
  const t = useT("chrome");
  useEffect(() => {
    console.error("[page error]", error.digest ?? "", error.message);
  }, [error]);

  return (
    <section role="alert" className="mx-auto max-w-3xl px-5 py-24 md:px-8">
      <h1 className="text-display">{t("error.title")}</h1>
      <p className="mt-6 font-serif text-xl text-muted-foreground">
        {t("error.body")}
      </p>
      <div className="mt-8 flex gap-3">
        <button type="button" onClick={reset} className="bg-primary-fill px-4 py-2 text-sm text-primary-fill-foreground">
          {t("error.retry")}
        </button>
        <Link href="/" className="border px-4 py-2 text-sm hover:bg-surface-low">
          {t("error.home")}
        </Link>
      </div>
      {error.digest && <p className="mt-6 text-xs text-muted-foreground">{t("error.reference", { digest: error.digest })}</p>}
    </section>
  );
}
