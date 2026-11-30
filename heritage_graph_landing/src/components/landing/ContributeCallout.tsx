import { APP_URL } from "@/lib/config";

export function ContributeCallout() {
  return (
    <section className="mx-auto max-w-7xl px-5 pb-20 md:px-8" aria-labelledby="contribute-h">
      <div className="flex flex-col gap-6 border bg-surface-low p-8 md:flex-row md:items-center md:justify-between md:p-12">
        <div className="max-w-[60ch]">
          <h2 id="contribute-h" className="text-3xl">
            Contribute to the archive
          </h2>
          <p className="mt-3 font-serif text-lg text-muted-foreground">
            Know a monument, festival, deity, person, guthi or ritual that is missing? Sign in to
            the curator app, add the record with its source, and it will go to review before it is
            published here.
          </p>
        </div>
        <a
          href={APP_URL}
          className="label-caps shrink-0 self-start bg-primary px-6 py-3 text-primary-foreground hover:bg-primary-container md:self-auto"
        >
          Open the curator app
        </a>
      </div>
    </section>
  );
}
