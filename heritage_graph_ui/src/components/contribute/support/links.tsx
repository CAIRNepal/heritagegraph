"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";

import { HgIcon, type HgIconName } from "@/components/hg-icon";

const WAY = "flex min-h-11 items-center gap-3 border border-border bg-card px-4 py-3 text-sm font-medium hover:border-primary";

function Way({ href, icon, label }: { href: string; icon: HgIconName; label: string }) {
  return (
    <Link href={href} className={WAY}>
      <HgIcon name={icon} size={22} className="shrink-0 text-primary" />
      {label}
    </Link>
  );
}

/** From a contribution to its consent, speaker and photo settings. */
export function ConsentLink({ entityId }: { entityId: string }) {
  const t = useTranslations("contributorSupport.care");
  return <Way href={`/contribute/consent/${entityId}`} icon="heritage-site" label={t("title")} />;
}

/** The three capture screens, for the contribute hub. */
export function CaptureWays() {
  const t = useTranslations("contributorSupport");
  return (
    <div className="grid gap-3 md:grid-cols-3">
      <Way href="/contribute/field-notes" icon="place" label={t("fieldNote.title")} />
      <Way href="/contribute/sightings" icon="festival" label={t("sighting.title")} />
      <Way href="/contribute/inscriptions" icon="manuscript" label={t("inscription.title")} />
    </div>
  );
}
