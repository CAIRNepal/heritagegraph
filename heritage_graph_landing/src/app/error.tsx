"use client";

import Link from "next/link";
import { useEffect } from "react";

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

/** Shown when a page fails to load its data (for example the backend is unreachable). */
export default function ErrorPage({ error, reset }: ErrorPageProps) {
  useEffect(() => {
    console.error("[page error]", error.digest ?? "", error.message);
  }, [error]);

  return (
    <section role="alert" className="mx-auto max-w-3xl px-5 py-24 md:px-8">
      <h1 className="text-display">This page could not be loaded</h1>
      <p className="mt-6 font-serif text-xl text-muted-foreground">
        The collection is temporarily unavailable. Nothing is lost; please try again in a moment.
      </p>
      <div className="mt-8 flex gap-3">
        <button type="button" onClick={reset} className="bg-primary-fill px-4 py-2 text-sm text-primary-fill-foreground">
          Try again
        </button>
        <Link href="/" className="border px-4 py-2 text-sm hover:bg-surface-low">
          Home
        </Link>
      </div>
      {error.digest && <p className="mt-6 text-xs text-muted-foreground">Reference: {error.digest}</p>}
    </section>
  );
}
