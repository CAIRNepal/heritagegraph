"use client";

import { useT } from "@/lib/use-t";

// Every statement here is documented in the repo; see the ticket #36 report for sources.
const STEP_KEYS = ["submitted", "sourced", "reviewed", "revisions"] as const;

/** How records are sourced and reviewed: a quiet reference block, not a peer of the collection above it. */
export function Provenance() {
  const t = useT("home");
  const steps = STEP_KEYS.map((key) => ({ key, title: t(`provenance.steps.${key}.title`), body: t(`provenance.steps.${key}.body`) }));
  return (
    <section className="border-t bg-surface-low" aria-labelledby="provenance-h">
      <div className="mx-auto grid max-w-7xl gap-8 px-5 py-12 md:px-8 lg:grid-cols-[1fr_2fr] lg:gap-14">
        <div>
          <h2 id="provenance-h" className="text-2xl">
            {t("provenance.heading")}
          </h2>
          <div className="mt-4 space-y-3 text-sm text-muted-foreground">
            <p>{t("provenance.intro")}</p>
            <p>{t("provenance.licence")}</p>
          </div>
        </div>
        <ol className="grid list-inside list-decimal gap-x-10 gap-y-5 text-sm sm:grid-cols-2">
          {steps.map((s) => (
            <li key={s.key} className="marker:text-muted-foreground">
              <h3 className="inline font-serif text-lg">{s.title}</h3>
              <p className="mt-1 text-muted-foreground">{s.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
