"use client";

import {
  IconChartBar,
  IconChevronDown,
  IconDatabase,
  IconFileDescription,
  IconFlag,
  IconGitFork,
  IconLayoutDashboard,
  IconLayoutGrid,
  IconListCheck,
  IconScale,
  IconShieldCheck,
  IconUsers,
  type Icon,
} from "@tabler/icons-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useUserRoles } from "@/hooks/use-user-roles";
import { archivalSecondaryButton } from "@/lib/shell-styles";
import { cn } from "@/lib/utils";

interface StaffShortcutsProps {
  /** "menu" folds the links into one button, for pages that lead with other content. */
  variant?: "grid" | "menu";
  className?: string;
}

/**
 * Buttons to the pages a curator or admin works in. Shows only what the signed-in
 * person can open, and nothing at all to anyone else.
 */
export function StaffShortcuts({ variant = "grid", className }: StaffShortcutsProps) {
  const t = useTranslations("staffShortcuts");
  const tNav = useTranslations("nav");
  const tInsights = useTranslations("adminInsights");
  const tStewardship = useTranslations("stewardship");
  const pathname = usePathname();
  const { isReviewer, isModerator, isStaff, reviewerRole } = useUserRoles();
  const isAdmin = isStaff || Boolean(reviewerRole?.is_active && reviewerRole.can_manage_roles);

  const links: { href: string; label: string; icon: Icon; show: boolean }[] = [
    { href: "/platform-admin/users", label: tNav("platformAdminUsers"), icon: IconUsers, show: isAdmin },
    { href: "/platform-admin/flags", label: tInsights("navLabel"), icon: IconFlag, show: isAdmin },
    { href: "/platform-admin/action-log", label: tStewardship("navLabel"), icon: IconShieldCheck, show: isAdmin },
    { href: "/review", label: tNav("reviewWorkspace"), icon: IconListCheck, show: isReviewer },
    { href: "/curation/contributions", label: tNav("contributionsQueue"), icon: IconFileDescription, show: isReviewer },
    { href: "/curation/identity", label: tNav("identityQueue"), icon: IconGitFork, show: isReviewer },
    { href: "/curation/conflicts", label: tNav("conflicts"), icon: IconScale, show: isReviewer },
    { href: "/curation/dashboard", label: tNav("reviewerDashboard"), icon: IconLayoutDashboard, show: isModerator },
    { href: "/moderation", label: tNav("datasetModeration"), icon: IconDatabase, show: isModerator },
    { href: "/curation/activity", label: tNav("activityLog"), icon: IconChartBar, show: isReviewer },
  ];
  const visible = links.filter((link) => link.show);
  if (visible.length === 0) return null;

  if (variant === "menu") {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" className={cn(archivalSecondaryButton, "h-11 gap-2 px-3.5", className)}>
            <IconLayoutGrid aria-hidden className="size-4" />
            {t("menu")}
            <IconChevronDown aria-hidden className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          {visible.map(({ href, label, icon: LinkIcon }) => {
            const current = pathname === href;
            return (
              <DropdownMenuItem key={href} asChild className={cn("min-h-11 gap-3 px-3", current && "font-medium")}>
                <Link href={href} aria-current={current ? "page" : undefined}>
                  <LinkIcon aria-hidden className="size-5" />
                  {label}
                </Link>
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  return (
    <nav aria-label={t("label")} className={className}>
      <ul className="grid grid-cols-2 pt-px pl-px sm:grid-cols-4">
        {visible.map(({ href, label, icon: LinkIcon }) => {
          const current = pathname === href;
          return (
            <li key={href} className="-mt-px -ml-px border border-border bg-card">
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "flex h-full min-h-12 items-center gap-2.5 px-3.5 py-2.5 text-sm transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                  current
                    ? "bg-secondary font-medium text-secondary-foreground"
                    : "text-foreground hover:bg-muted hover:text-primary",
                )}
              >
                <LinkIcon aria-hidden className="size-5 shrink-0" />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
