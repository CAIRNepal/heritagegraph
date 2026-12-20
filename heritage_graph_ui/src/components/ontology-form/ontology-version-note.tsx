"use client";

import { useTranslations } from "next-intl";

import { ONTOLOGY_VERSION } from "@/lib/ontology/__generated__/ontology-version";
import { cn } from "@/lib/utils";

interface OntologyVersionNoteProps {
  className?: string;
}

/**
 * Which ontology this form was generated from: the platform schema version and
 * the upstream HeritageGraph release it merges. Read from the module that
 * tools/ontology_version.py writes, so it always matches the README table.
 */
export function OntologyVersionNote({ className }: OntologyVersionNoteProps) {
  const t = useTranslations("ontologyVersion");
  const v = ONTOLOGY_VERSION;
  const release = `${v.upstreamRepository}/releases/tag/${v.upstreamTag}`;
  return (
    <p className={cn("text-xs text-muted-foreground", className)}>
      {t.rich("note", {
        platform: v.platformVersion,
        upstream: v.upstreamVersion,
        link: (chunks) => (
          <a
            href={release}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-primary decoration-1 underline-offset-[3px] hover:text-primary"
          >
            {chunks}
          </a>
        ),
      })}
    </p>
  );
}
