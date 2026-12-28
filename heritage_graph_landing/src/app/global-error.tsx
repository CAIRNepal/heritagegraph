"use client";

import { useT } from "@/lib/use-t";

interface GlobalErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

/** Last resort when the root layout itself fails; it replaces the whole document, so it carries its own html/body. */
export default function GlobalError({ error, reset }: GlobalErrorProps) {
  const t = useT("chrome");
  return (
    <html lang={t.locale}>
      <body style={{ fontFamily: "system-ui, sans-serif", margin: 0, padding: "6rem 1.25rem", maxWidth: "48rem", marginInline: "auto" }}>
        <h1 style={{ fontWeight: 400, fontSize: "2rem" }}>{t("globalError.title")}</h1>
        <p style={{ lineHeight: 1.6 }}>{t("globalError.body")}</p>
        <button type="button" onClick={reset} style={{ padding: "0.5rem 1rem", font: "inherit" }}>
          {t("globalError.retry")}
        </button>
        {error.digest && <p style={{ fontSize: "0.75rem", opacity: 0.7 }}>{t("globalError.reference", { digest: error.digest })}</p>}
      </body>
    </html>
  );
}
