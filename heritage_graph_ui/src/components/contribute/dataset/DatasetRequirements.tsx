import { RESOURCE_NAMESPACE, SAMPLE_TTL_URL, SUPPORTED_CLASSES } from "@/lib/dataset-submission/constants";

/** Sample download and the short "required fields" list. */
export function DatasetRequirements() {
  return (
    <aside className="flex flex-col gap-3 border p-4 text-sm" aria-label="Dataset requirements">
      <h2 className="text-base font-semibold">Before you upload</h2>
      <p>
        <a className="font-medium underline" href={SAMPLE_TTL_URL} download>
          Download the sample .ttl file
        </a>{" "}
        and copy its structure.
      </p>
      <ul className="list-disc space-y-1 pl-5">
        <li>
          Every record has exactly one of these classes: {SUPPORTED_CLASSES.join(", ")}.
        </li>
        <li>Every record has a label (rdfs:label).</li>
        <li>
          Every record IRI starts with <code className="break-all">{RESOURCE_NAMESPACE}</code>
        </li>
        <li>Turtle (.ttl) only, one file per upload.</li>
      </ul>
    </aside>
  );
}
