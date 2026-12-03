import type { MediaItem } from "@/lib/heritage-record";

interface ViewerPlaceholdersProps {
  models: MediaItem[];
}

const SLOT =
  "flex aspect-video flex-col items-center justify-center border border-dashed bg-surface-low p-4 text-center";

/** Labelled slots for the 3D viewer and deep-zoom viewer, which are not built yet. */
export function ViewerPlaceholders({ models }: ViewerPlaceholdersProps) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {models.map((m) => (
        <li key={m.id} className={SLOT}>
          <p className="font-serif text-lg">3D model: {m.caption}</p>
          <p className="label-caps text-outline">3D viewer coming soon</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {m.credit} · {m.licence}
          </p>
        </li>
      ))}
      <li className={SLOT}>
        <p className="font-serif text-lg">Deep-zoom image</p>
        <p className="label-caps text-outline">Deep-zoom viewer coming soon</p>
      </li>
    </ul>
  );
}
