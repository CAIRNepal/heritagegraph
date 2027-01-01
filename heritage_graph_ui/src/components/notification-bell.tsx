"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Bell, CheckCheck, Loader2 } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import {
  useNotifications,
  type Notification,
} from "@/hooks/use-notifications";
import { HgIcon, type HgIconName } from "@/components/hg-icon";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const TYPE_ICONS = {
  submission_update: "contribute",
  comment: "oral-history",
  moderation: "search",
  suggestion_review: "manuscript",
  review_decision: "provenance",
  revision: "history",
  reaction: "community",
  fork: "graph",
  general: "help",
  project_state_changed: "datasets",
  project_comment: "oral-history",
} as const satisfies Record<string, HgIconName>;

type NotificationType = keyof typeof TYPE_ICONS;

function notificationType(value: string): NotificationType {
  return Object.hasOwn(TYPE_ICONS, value) ? (value as NotificationType) : "general";
}

function resolveNotificationLink(notification: Notification): string {
  if (notification.link && notification.link.startsWith("/")) {
    return notification.link;
  }
  if (notification.entity_id) {
    return `/knowledge/entity/view/${notification.entity_id}`;
  }
  return "/dashboard";
}

function NotificationItem({
  notification,
  onOpen,
}: {
  notification: Notification;
  onOpen: (notification: Notification) => void;
}) {
  const t = useTranslations("notificationBell");
  const type = notificationType(notification.notification_type);
  const unread = !notification.is_read;
  const actor = notification.actor_display_name || notification.actor_username;
  // Most messages already name the record, so only add it when they do not.
  const entityName =
    notification.entity_name && !notification.message.includes(notification.entity_name)
      ? notification.entity_name
      : null;

  return (
    <li className="border-b border-border last:border-b-0">
      <Link
        href={resolveNotificationLink(notification)}
        onClick={() => onOpen(notification)}
        className={cn(
          "flex items-start gap-3 px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
          unread ? "bg-primary/5 hover:bg-primary/10" : "hover:bg-muted",
        )}
      >
        <span
          className={cn(
            "flex size-9 shrink-0 items-center justify-center border border-border bg-background",
            unread ? "text-primary" : "text-muted-foreground",
          )}
        >
          <HgIcon name={TYPE_ICONS[type]} className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              "line-clamp-3 text-sm leading-snug text-foreground [overflow-wrap:anywhere]",
              unread && "font-medium",
            )}
          >
            {notification.message}
          </span>
          {entityName ? (
            <span className="mt-0.5 line-clamp-1 text-xs text-foreground [overflow-wrap:anywhere]">
              {entityName}
            </span>
          ) : null}
          <span className="mt-1 block text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {[
              t(`types.${type}`),
              actor,
              formatDistanceToNow(new Date(notification.created_at), { addSuffix: true }),
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </span>
        {unread ? (
          <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary">
            <span className="sr-only">{t("unread")}</span>
          </span>
        ) : null}
      </Link>
    </li>
  );
}

function NotificationSkeleton() {
  return (
    <div aria-hidden="true">
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="flex gap-3 border-b border-border px-4 py-3 last:border-b-0">
          <Skeleton className="size-9 shrink-0" />
          <div className="flex-1 space-y-2 py-0.5">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-3 w-2/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function NotificationBell() {
  const t = useTranslations("notificationBell");
  const [open, setOpen] = useState(false);
  const {
    notifications,
    unreadCount,
    totalCount,
    hasMore,
    loading,
    loadingMore,
    error,
    fetchNotifications,
    loadMore,
    markAsRead,
    markAllAsRead,
  } = useNotifications({ pageSize: 15 });

  const handleOpenItem = (notification: Notification) => {
    if (!notification.is_read) void markAsRead([notification.notification_id]);
    setOpen(false);
  };

  const isEmpty = notifications.length === 0;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={unreadCount > 0 ? t("openUnread", { count: unreadCount }) : t("title")}
          className="relative size-11 shrink-0 overflow-visible rounded-none border border-border hover:border-foreground hover:bg-transparent"
        >
          <Bell className="size-4" aria-hidden="true" />
          {unreadCount > 0 ? (
            <span className="pointer-events-none absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground ring-2 ring-background">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      {/* The panel is capped to the space Radix measures below the bell; only the
          list scrolls, so the header and "Load more" always stay in view. */}
      <PopoverContent
        align="end"
        aria-labelledby="notification-bell-title"
        className="flex max-h-[min(34rem,var(--radix-popover-content-available-height))] w-[min(26rem,calc(100vw-1.5rem))] flex-col overflow-hidden p-0"
        sideOffset={8}
        collisionPadding={12}
      >
        <div className="flex min-h-14 shrink-0 items-center justify-between gap-3 border-b border-border py-1.5 pl-4 pr-2">
          <div className="min-w-0">
            <h2 id="notification-bell-title" className="font-serif text-lg font-semibold leading-tight">
              {t("title")}
            </h2>
            {totalCount > 0 ? (
              <p className="text-xs text-muted-foreground">
                {unreadCount > 0
                  ? t("unreadOfTotal", { unread: unreadCount, total: totalCount })
                  : t("total", { count: totalCount })}
              </p>
            ) : null}
          </div>
          {unreadCount > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-11 shrink-0 px-2 text-xs sm:h-9"
              onClick={() => void markAllAsRead()}
            >
              <CheckCheck className="size-4" aria-hidden="true" />
              {t("markAllRead")}
            </Button>
          ) : null}
        </div>

        <div
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
          aria-busy={loading || loadingMore}
        >
          {!isEmpty ? (
            <ul>
              {notifications.map((n) => (
                <NotificationItem key={n.notification_id} notification={n} onOpen={handleOpenItem} />
              ))}
            </ul>
          ) : loading ? (
            <NotificationSkeleton />
          ) : error ? (
            <div role="alert" className="px-4 py-8 text-center">
              <p className="text-sm">{t("loadError")}</p>
              <Button
                variant="outline"
                size="sm"
                className="mt-3 h-11 sm:h-9"
                onClick={() => void fetchNotifications()}
              >
                {t("retry")}
              </Button>
            </div>
          ) : (
            <div className="px-4 py-8 text-center">
              <Bell className="mx-auto size-6 text-muted-foreground" aria-hidden="true" />
              <p className="mt-3 text-sm font-medium">{t("empty")}</p>
              <p className="mt-1 text-xs text-muted-foreground">{t("emptyHint")}</p>
            </div>
          )}
        </div>

        {hasMore && !isEmpty ? (
          <div className="shrink-0 border-t border-border p-1.5">
            {error ? (
              <p role="alert" className="px-2 pb-1 pt-1.5 text-center text-xs text-destructive">
                {t("loadError")}
              </p>
            ) : null}
            <Button
              variant="ghost"
              size="sm"
              className="h-11 w-full text-xs sm:h-9"
              onClick={() => void loadMore()}
              disabled={loadingMore}
            >
              {loadingMore ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              {loadingMore ? t("loading") : error ? t("retry") : t("loadMore")}
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
