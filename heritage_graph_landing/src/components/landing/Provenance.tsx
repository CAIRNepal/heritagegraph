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

/** How records are sourced and reviewed: a quiet reference block, not a peer of the collection above it. */
export function Provenance() {
  return (
    <section className="border-t bg-surface-low" aria-labelledby="provenance-h">
      <div className="mx-auto grid max-w-7xl gap-8 px-5 py-12 md:px-8 lg:grid-cols-[1fr_2fr] lg:gap-14">
        <div>
          <h2 id="provenance-h" className="text-2xl">
            Sources and review
          </h2>
          <div className="mt-4 space-y-3 text-sm text-muted-foreground">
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
        </div>
        <ol className="grid list-inside list-decimal gap-x-10 gap-y-5 text-sm sm:grid-cols-2">
          {STEPS.map((s) => (
            <li key={s.title} className="marker:text-muted-foreground">
              <h3 className="inline font-serif text-lg">{s.title}</h3>
              <p className="mt-1 text-muted-foreground">{s.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
