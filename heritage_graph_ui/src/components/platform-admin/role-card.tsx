"use client";

import {
  IconAlertTriangle,
  IconHistory,
  IconLock,
  IconMinus,
  IconPlus,
  IconScale,
  IconUserCheck,
  IconUserStar,
  type Icon,
} from "@tabler/icons-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { getPublicApiUrl } from "@/lib/api-base";
import { apiFetchJson, getApiErrorMessage, isApiError } from "@/lib/api-client";
import { formatDay } from "@/lib/contribution-stage";
import {
  EXPERTISE_AREAS,
  REVIEWER_ROLES,
  ROLE_LABEL_KEY,
  accessChange,
  displayName,
  isLockedOut,
  reviewGroups,
  type Access,
  type PlatformAdminUser,
  type ReviewerRoleName,
} from "@/lib/platform-admin";
import { archivalPrimaryButton, archivalSecondaryButton } from "@/lib/shell-styles";
import { cn } from "@/lib/utils";

const ROLE_ICON: Record<ReviewerRoleName, Icon> = {
  community_reviewer: IconUserCheck,
  domain_expert: IconUserStar,
  expert_curator: IconScale,
};

type Pending = "save" | "restore" | "remove" | "groups";

const isKnownArea = (area: string): area is (typeof EXPERTISE_AREAS)[number] =>
  (EXPERTISE_AREAS as readonly string[]).includes(area);

function AccessList({ title, items, gain }: { title: string; items: Access[]; gain: boolean }) {
  const t = useTranslations("platformAdmin");
  if (items.length === 0) return null;
  const ItemIcon = gain ? IconPlus : IconMinus;
  return (
    <div>
      <p className="font-medium text-foreground">{title}</p>
      <ul className="mt-1.5 space-y-1.5">
        {items.map((item) => (
          <li key={item} className="flex items-start gap-2">
            <ItemIcon
              aria-hidden
              className={cn("mt-0.5 size-4 shrink-0", gain ? "text-success" : "text-destructive")}
            />
            {t(`accessItems.${item}`)}
          </li>
        ))}
      </ul>
    </div>
  );
}

interface RoleCardProps {
  user: PlatformAdminUser;
  token: string;
  /** Called after a change, and after a refusal, which means the page is out of date. */
  onChanged: () => void;
}

/** Grant, change, remove or restore one person's reviewer role. */
export function RoleCard({ user, token, onChanged }: RoleCardProps) {
  const locale = useLocale();
  const t = useTranslations("platformAdmin");
  const tCommon = useTranslations("common");
  const record = user.reviewer_role;
  const current = record?.is_active ? record.role : null;
  const former = record && !record.is_active ? record.role : null;
  const groups = reviewGroups(user);
  const name = displayName(user);

  const [choice, setChoice] = useState<ReviewerRoleName | null>(current);
  const [areas, setAreas] = useState<string[]>(record?.expertise_areas ?? []);
  const [confirming, setConfirming] = useState<Pending | null>(null);
  // Kept while the dialog fades out, so its text does not change under the reader.
  const [dialog, setDialog] = useState<Pending>("save");
  const [saving, setSaving] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const changed = useRef(false);

  // A saved change arrives as a new record: start again from what is stored.
  useEffect(() => {
    setChoice(record?.is_active ? record.role : null);
    setAreas(record?.expertise_areas ?? []);
    if (changed.current) {
      changed.current = false;
      headingRef.current?.focus();
    }
  }, [record]);

  // The dialog has no trigger of its own, so closing it would drop keyboard focus.
  const openerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (confirming === null) openerRef.current?.focus();
  }, [confirming]);

  const ask = (action: Pending) => {
    openerRef.current = document.activeElement as HTMLElement | null;
    setDialog(action);
    setConfirming(action);
  };

  const storedAreas = record?.expertise_areas ?? [];
  const areasChanged = [...areas].sort().join("\n") !== [...storedAreas].sort().join("\n");
  const roleChanged = choice !== current;
  const canSave = choice !== null && (roleChanged || areasChanged);

  const send = async (action: Pending) => {
    const removing = action === "remove" || action === "groups";
    const role = action === "restore" ? former : choice;
    const url = `${getPublicApiUrl()}/data/api/reviewer-roles/${removing ? `${record?.id}/revoke` : "assign"}/`;
    setSaving(true);
    try {
      await apiFetchJson(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: removing
          ? undefined
          : JSON.stringify({
              user_id: user.id,
              role,
              // Left out when untouched: the API then keeps what is recorded.
              ...(action === "save" && areasChanged ? { expertise_areas: areas } : {}),
            }),
      });
      changed.current = true;
      onChanged();
      toast.success(
        removing ? t("removeSuccess", { name }) : roleChanged || former ? t("assignSuccess") : t("expertise.saved"),
      );
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("assignError")));
      // Nothing to reload when the server never answered: keep the choices on screen.
      if (isApiError(err) && err.status < 500) onChanged();
    } finally {
      setSaving(false);
      setConfirming(null);
    }
  };

  const target = dialog === "save" ? choice : dialog === "restore" ? former : null;
  const change = accessChange(current, target);
  const targetLabel = target ? t(ROLE_LABEL_KEY[target]) : "";
  const title =
    dialog === "groups"
      ? t("confirmGroups", { name })
      : dialog === "remove" && current
        ? t("confirmRemove", { name, role: t(ROLE_LABEL_KEY[current]) })
        : dialog === "restore"
          ? t("confirmRestore", { name, role: targetLabel })
          : current
            ? t("confirmChange", { name, from: t(ROLE_LABEL_KEY[current]), to: targetLabel })
            : t("confirmGrant", { name, role: targetLabel });
  const confirmLabel = {
    save: current ? t("changeRole") : t("giveRole"),
    restore: t("restoreRole"),
    remove: t("removeRole"),
    groups: t("removeGroups"),
  }[dialog];

  const selectableAreas = [...EXPERTISE_AREAS, ...storedAreas.filter((area) => !isKnownArea(area))];

  return (
    <Card>
      <CardContent className="space-y-5">
        <div>
          <h2
            ref={headingRef}
            tabIndex={-1}
            id="role-heading"
            className="font-serif text-2xl font-semibold outline-none"
          >
            {t("assignRole")}
          </h2>
          {former ? null : (
            <p className="mt-1 text-sm text-muted-foreground [overflow-wrap:anywhere]">
              {current && record ? (
                <>
                  {t("roleNow", { name, role: t(ROLE_LABEL_KEY[current]) })}{" "}
                  {record.assigned_by
                    ? t("setBy", { name: record.assigned_by, date: formatDay(locale, record.updated_at) })
                    : t("setOn", { date: formatDay(locale, record.updated_at) })}
                </>
              ) : (
                t("roleNone", { name })
              )}
            </p>
          )}
        </div>

        {former && record ? (
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border border-border bg-muted/50 p-4">
            <div className="flex min-w-0 flex-1 basis-64 items-start gap-3 text-sm">
              <IconHistory aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
              <div className="min-w-0 space-y-0.5">
                <p className="font-medium">{t("formerTitle", { role: t(ROLE_LABEL_KEY[former]) })}</p>
                <p className="text-muted-foreground">{t("formerBody", { date: formatDay(locale, record.updated_at) })}</p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              className={cn(archivalSecondaryButton, "h-11 px-4")}
              disabled={saving}
              onClick={() => ask("restore")}
            >
              {t("restoreRole")}
            </Button>
          </div>
        ) : null}

        {!current && groups.length > 0 && !user.is_staff ? (
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border border-warning bg-warning-soft p-4 text-warning-on-soft">
            <p className="flex min-w-0 flex-1 basis-64 items-start gap-3 text-sm">
              <IconAlertTriangle aria-hidden className="mt-0.5 size-5 shrink-0" />
              {t(former ? "groupsLeft" : "groupsOnly", { groups: groups.join(", "), count: groups.length })}
            </p>
            {former ? (
              <Button
                type="button"
                variant="outline"
                className={cn(
                  archivalSecondaryButton,
                  "h-11 border-current px-4 text-warning-on-soft hover:text-warning-on-soft",
                )}
                disabled={saving}
                onClick={() => ask("groups")}
              >
                {t("removeGroups")}
              </Button>
            ) : null}
          </div>
        ) : null}

        {current && record?.lock ? (
          <p id="role-lock" className="flex items-start gap-3 border border-border bg-muted/50 p-4 text-sm text-pretty">
            <IconLock aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
            {t(`lock.${record.lock}`)}
          </p>
        ) : null}

        <RadioGroup
          aria-labelledby="role-heading"
          value={choice ?? ""}
          onValueChange={(value) => setChoice(value as ReviewerRoleName)}
          className="gap-0 divide-y divide-border border border-border"
        >
          {REVIEWER_ROLES.map((role) => {
            const RoleIcon = ROLE_ICON[role];
            const locked = isLockedOut(record, role);
            return (
              <label
                key={role}
                className={cn(
                  "flex items-start gap-3 p-4 transition-colors",
                  locked ? "cursor-not-allowed" : "cursor-pointer",
                  choice === role ? "bg-secondary/60" : !locked && "hover:bg-muted/50",
                )}
              >
                <RadioGroupItem
                  value={role}
                  disabled={locked || saving}
                  className="mt-0.5"
                  aria-describedby={locked ? `${role}-hint role-lock` : `${role}-hint`}
                />
                <span className="min-w-0 flex-1 space-y-0.5">
                  <span className={cn("block text-sm font-medium", locked && "text-muted-foreground")}>
                    {t(ROLE_LABEL_KEY[role])}
                  </span>
                  <span id={`${role}-hint`} className="block text-sm text-muted-foreground">
                    {t(`roleHints.${role}`)}
                  </span>
                </span>
                {locked ? (
                  <IconLock aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                ) : (
                  <RoleIcon aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                )}
              </label>
            );
          })}
        </RadioGroup>

        {choice ? (
          <fieldset aria-describedby="expertise-hint">
            <legend className="text-sm font-medium">{t("expertise.title")}</legend>
            <p id="expertise-hint" className="mt-0.5 text-sm text-muted-foreground">
              {t("expertise.hint")}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {selectableAreas.map((area) => {
                const checked = areas.includes(area);
                return (
                  <label
                    key={area}
                    className={cn(
                      "inline-flex min-h-11 cursor-pointer items-center gap-2 border px-3 text-sm transition-colors [overflow-wrap:anywhere]",
                      checked
                        ? "border-secondary-foreground/30 bg-secondary text-secondary-foreground"
                        : "border-border hover:border-foreground",
                    )}
                  >
                    <Checkbox
                      className="rounded-none"
                      checked={checked}
                      disabled={saving}
                      onCheckedChange={(on) =>
                        setAreas((prev) => (on === true ? [...prev, area] : prev.filter((a) => a !== area)))
                      }
                    />
                    {isKnownArea(area) ? t(`expertise.areas.${area}`) : area.replace(/_/g, " ")}
                  </label>
                );
              })}
            </div>
          </fieldset>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            className={cn(archivalPrimaryButton, "h-11 px-5")}
            disabled={!canSave || saving}
            onClick={() => (roleChanged ? ask("save") : void send("save"))}
          >
            {t("saveChanges")}
          </Button>
          {roleChanged || areasChanged ? (
            <Button
              type="button"
              variant="ghost"
              className="h-11"
              disabled={saving}
              onClick={() => {
                setChoice(current);
                setAreas(storedAreas);
              }}
            >
              {t("discard")}
            </Button>
          ) : null}
          {current ? (
            <Button
              type="button"
              variant="outline"
              className={cn(
                archivalSecondaryButton,
                "h-11 px-5 text-destructive hover:border-destructive hover:text-destructive sm:ml-auto",
              )}
              disabled={saving || isLockedOut(record, null)}
              aria-describedby={isLockedOut(record, null) ? "role-lock" : undefined}
              onClick={() => ask("remove")}
            >
              {t("removeRole")}
            </Button>
          ) : null}
        </div>

        <ConfirmActionDialog
          open={confirming !== null}
          onOpenChange={(open) => !open && setConfirming(null)}
          title={title}
          description={
            <div className="space-y-4">
              {dialog === "groups" ? (
                <p>{t("confirmGroupsBody", { groups: groups.join(", "), count: groups.length })}</p>
              ) : user.is_staff ? (
                <p>{t("staffKeepsAccess")}</p>
              ) : (
                <>
                  <AccessList gain title={t("gains")} items={change.gains} />
                  <AccessList gain={false} title={t("loses")} items={change.loses} />
                </>
              )}
              {dialog === "remove" ? <p>{t("confirmRemoveBody")}</p> : null}
            </div>
          }
          confirmLabel={confirmLabel}
          cancelLabel={tCommon("cancel")}
          confirmVariant={dialog === "remove" || dialog === "groups" ? "destructive" : "default"}
          onConfirm={() => send(dialog)}
        />
      </CardContent>
    </Card>
  );
}
