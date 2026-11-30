interface Step {
  title: string;
  body: string;
}

// Every statement here is documented in the repo; see the ticket #36 report for sources.
const STEPS: Step[] = [
  {
    title: "Submitted by contributors",
    body: "Contributors sign in and submit records through ontology-driven forms. Each submission names its contributor and starts as pending review.",
  },
  {
    title: "Sourced and rated",
    body: "Every form asks for the source of the information, either a registered data source or a citation, and the contributor's confidence. A record with no source cannot be accepted.",
  },
  {
    title: "Reviewed before publication",
    body: "Reviewers examine each submission in a review queue. Only accepted records are published; pending and rejected records are not shown on this site.",
  },
  {
    title: "Edits stay reviewed",
    body: "A published record is never edited in place. A change is staged as a new revision for review, and the accepted content stays live until it is approved.",
  },
];

export function Provenance() {
  return (
    <section className="mx-auto max-w-7xl px-5 pb-20 md:px-8" aria-labelledby="provenance-h">
      <h2 id="provenance-h" className="mb-6 border-b pb-3 text-3xl">
        Sources and review
      </h2>
      <div className="grid gap-10 lg:grid-cols-[1fr_2fr]">
        <div className="space-y-4 font-serif text-lg text-muted-foreground">
          <p>
            HeritageGraph is a platform by CAIR-Nepal for publishing cultural heritage data as
            linked open data. Records are modelled on the CIDOC-CRM ontology, extended with PROV-O
            for provenance.
          </p>
          <p>
            Published data is released under the Creative Commons Attribution 4.0 International
            licence (CC BY 4.0), unless a resource carries a more restrictive access tier.
          </p>
        </div>
        <ol className="grid gap-px border bg-border sm:grid-cols-2">
          {STEPS.map((s, i) => (
            <li key={s.title} className="bg-background p-5 md:p-6">
              <span className="label-caps text-accent">Step {i + 1}</span>
              <h3 className="mt-2 text-xl">{s.title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{s.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
