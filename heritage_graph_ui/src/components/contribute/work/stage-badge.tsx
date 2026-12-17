import { useTranslations } from "next-intl";

import { HgIcon } from "@/components/hg-icon";
import { TONE_CLASS, asStage, stageMeta } from "@/lib/contribution-stage";
import type { ContributionStage } from "@/lib/types/contribution";
import { cn } from "@/lib/utils";

interface StageBadgeProps {
  stage: ContributionStage;
  className?: string;
}

/** A contribution's stage as an icon and a word; never colour alone. */
export function StageBadge({ stage, className }: StageBadgeProps) {
  const t = useTranslations("myContributions.stages");
  const safe = asStage(stage);
  const meta = stageMeta(safe);

  return (
    <span
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1.5 border px-2.5 text-xs font-medium whitespace-nowrap",
        TONE_CLASS[meta.tone],
        className,
      )}
    >
      <HgIcon name={meta.icon} className="size-3.5" />
      {t(`${safe}.label`)}
    </span>
  );
}
