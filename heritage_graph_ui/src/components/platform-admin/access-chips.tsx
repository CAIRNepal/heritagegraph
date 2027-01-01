import { IconBan, IconHistory, IconScale, IconShieldCheck, IconUserCheck, type Icon } from "@tabler/icons-react";
import { useTranslations } from "next-intl";

import { TONE_CLASS, type StageTone } from "@/lib/contribution-stage";
import { ROLE_LABEL_KEY, reviewGroups, type PlatformAdminUser } from "@/lib/platform-admin";
import { cn } from "@/lib/utils";

/** What an account can do, as icon-and-word chips. A plain contributor gets one quiet word. */
export function AccessChips({ user, className }: { user: PlatformAdminUser; className?: string }) {
  const t = useTranslations("platformAdmin");
  const role = user.reviewer_role?.is_active ? user.reviewer_role.role : null;

  const chips: { key: string; label: string; icon: Icon; tone: StageTone }[] = [];
  if (!user.is_active) chips.push({ key: "inactive", label: t("inactiveBadge"), icon: IconBan, tone: "danger" });
  if (user.is_superuser) {
    chips.push({ key: "super", label: t("superuserBadge"), icon: IconShieldCheck, tone: "action" });
  } else if (user.is_staff) {
    chips.push({ key: "staff", label: t("staffBadge"), icon: IconShieldCheck, tone: "action" });
  }
  if (role) {
    chips.push({
      key: "role",
      label: ROLE_LABEL_KEY[role] ? t(ROLE_LABEL_KEY[role]) : role,
      icon: role === "expert_curator" ? IconScale : IconUserCheck,
      tone: "pending",
    });
  } else {
    if (user.reviewer_role) {
      chips.push({
        key: "former",
        label: t("formerRole", { role: t(ROLE_LABEL_KEY[user.reviewer_role.role]) }),
        icon: IconHistory,
        tone: "neutral",
      });
    }
    // Group membership without a reviewer role still opens the curation pages.
    for (const group of reviewGroups(user)) {
      chips.push({ key: group, label: t("groupChip", { group }), icon: IconUserCheck, tone: "neutral" });
    }
  }

  if (chips.length === 0) {
    return <span className={cn("text-sm text-muted-foreground", className)}>{t("contributor")}</span>;
  }
  return (
    <span className={cn("flex flex-wrap gap-1.5", className)}>
      {chips.map(({ key, label, icon: ChipIcon, tone }) => (
        <span
          key={key}
          className={cn(
            "inline-flex h-6 items-center gap-1.5 border px-2 text-xs font-medium whitespace-nowrap",
            TONE_CLASS[tone],
          )}
        >
          <ChipIcon aria-hidden className="size-3.5" />
          {label}
        </span>
      ))}
    </span>
  );
}
