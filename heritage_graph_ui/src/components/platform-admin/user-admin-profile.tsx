"use client";

import { IconAlertTriangle, IconArrowLeft, IconAward, IconExternalLink } from "@tabler/icons-react";
import Image from "next/image";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { AccessChips } from "@/components/platform-admin/access-chips";
import { PrivateEmail } from "@/components/platform-admin/private-email";
import { StaffShortcuts } from "@/components/platform-admin/staff-shortcuts";
import { ProfileDetails, ProfileOrganizations, type UserData } from "@/components/profile/profile-details";
import { ProfileTabs } from "@/components/profile/profile-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { useUserRoles } from "@/hooks/use-user-roles";
import { getPublicApiUrl } from "@/lib/api-base";
import { apiFetchJson, getApiErrorMessage, isApiError } from "@/lib/api-client";
import { formatDay } from "@/lib/contribution-stage";
import {
  REVIEWER_ROLES,
  ROLE_LABEL_KEY,
  displayName,
  initials,
  type PlatformAdminUser,
  type ReviewerRoleName,
} from "@/lib/platform-admin";
import { resolveMediaSrc } from "@/lib/resolve-media-src";
import { archivalPrimaryButton, archivalSecondaryButton } from "@/lib/shell-styles";
import { cn } from "@/lib/utils";

function ProfileSkeleton() {
  const t = useTranslations("platformAdmin");
  return (
    <div role="status" className="flex flex-col gap-6 lg:flex-row">
      <span className="sr-only">{t("loadingUser")}</span>
      <div aria-hidden className="w-full shrink-0 space-y-5 border border-border bg-card p-6 lg:w-[380px]">
        <div className="flex gap-4">
          <Skeleton className="size-20 shrink-0 motion-reduce:animate-none" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-6 w-3/4 motion-reduce:animate-none" />
            <Skeleton className="h-4 w-1/2 motion-reduce:animate-none" />
          </div>
        </div>
        <Skeleton className="h-11 w-full motion-reduce:animate-none" />
        <Skeleton className="h-11 w-full motion-reduce:animate-none" />
      </div>
      <div aria-hidden className="flex-1 space-y-4 border border-border bg-card p-6">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-14 w-full motion-reduce:animate-none" />
        ))}
      </div>
    </div>
  );
}

interface RoleCardProps {
  user: PlatformAdminUser;
  token: string;
  onSaved: () => void;
}

function RoleCard({ user, token, onSaved }: RoleCardProps) {
  const t = useTranslations("platformAdmin");
  const tCommon = useTranslations("common");
  const current = user.reviewer_role?.is_active ? user.reviewer_role.role : null;
  const [choice, setChoice] = useState<ReviewerRoleName | null>(current);
  const [confirming, setConfirming] = useState(false);
  const name = displayName(user);

  const save = async () => {
    if (!choice) return;
    try {
      // expertise_areas is left out on purpose: the API then keeps what is recorded.
      await apiFetchJson(`${getPublicApiUrl()}/data/api/reviewer-roles/assign/`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: user.id, role: choice }),
      });
      toast.success(t("assignSuccess"));
      setConfirming(false);
      onSaved();
    } catch (err) {
      setConfirming(false);
      toast.error(getApiErrorMessage(err, t("assignError")));
    }
  };

  return (
    <Card>
      <CardContent className="space-y-5">
        <div>
          <h2 id="role-heading" className="font-serif text-2xl font-semibold">
            {t("assignRole")}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {current ? t("roleNow", { name, role: t(ROLE_LABEL_KEY[current]) }) : t("roleNone", { name })}
          </p>
        </div>
        <RadioGroup
          aria-labelledby="role-heading"
          value={choice ?? ""}
          onValueChange={(value) => setChoice(value as ReviewerRoleName)}
          className="gap-0 divide-y divide-border border border-border"
        >
          {REVIEWER_ROLES.map((role) => (
            <label
              key={role}
              className={cn(
                "flex cursor-pointer items-start gap-3 p-4 transition-colors",
                choice === role ? "bg-secondary/60" : "hover:bg-muted/50",
              )}
            >
              <RadioGroupItem value={role} className="mt-0.5" aria-describedby={`${role}-hint`} />
              <span className="space-y-0.5">
                <span className="block text-sm font-medium">{t(ROLE_LABEL_KEY[role])}</span>
                <span id={`${role}-hint`} className="block text-sm text-muted-foreground">
                  {t(`roleHints.${role}`)}
                </span>
              </span>
            </label>
          ))}
        </RadioGroup>
        <Button
          type="button"
          className={cn(archivalPrimaryButton, "h-11 px-5")}
          disabled={!choice || choice === current}
          onClick={() => setConfirming(true)}
        >
          {t("assignSubmit")}
        </Button>
        {choice ? (
          <ConfirmActionDialog
            open={confirming}
            onOpenChange={setConfirming}
            title={t("confirmTitle", { name, role: t(ROLE_LABEL_KEY[choice]) })}
            description={t(`roleHints.${choice}`)}
            confirmLabel={t("assignSubmit")}
            cancelLabel={tCommon("cancel")}
            onConfirm={save}
          />
        ) : null}
      </CardContent>
    </Card>
  );
}

export function UserAdminProfile({ id }: { id: string }) {
  const locale = useLocale();
  const t = useTranslations("platformAdmin");
  const { data: session } = useSession();
  const token = session?.accessToken;
  const roles = useUserRoles();
  const canAssign = roles.isStaff || Boolean(roles.reviewerRole?.can_manage_roles);

  const [user, setUser] = useState<PlatformAdminUser | null>(null);
  const [profile, setProfile] = useState<UserData | null>(null);
  const [profileFailed, setProfileFailed] = useState(false);
  const [error, setError] = useState<"missing" | "failed" | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    const { signal } = controller;
    const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
    const base = getPublicApiUrl();
    setError(null);
    setProfileFailed(false);
    (async () => {
      let account: PlatformAdminUser;
      try {
        account = await apiFetchJson<PlatformAdminUser>(
          `${base}/data/api/platform-admin/users/${encodeURIComponent(id)}/`,
          { headers, signal },
        );
      } catch (err) {
        if (!signal.aborted) setError(isApiError(err) && err.status === 404 ? "missing" : "failed");
        return;
      }
      if (signal.aborted) return;
      setUser(account);
      // The same record the public profile shows. Account controls still work without it.
      try {
        const next = await apiFetchJson<UserData>(
          `${base}/data/api/user/by-username/${encodeURIComponent(account.username)}/`,
          { headers, signal },
        );
        if (!signal.aborted) setProfile(next);
      } catch {
        if (!signal.aborted) setProfileFailed(true);
      }
    })();
    return () => controller.abort();
  }, [id, token, reload]);

  const retry = () => setReload((n) => n + 1);
  const back = (
    <Link
      href="/platform-admin/users"
      className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <IconArrowLeft aria-hidden className="size-4" />
      {t("backToUsers")}
    </Link>
  );

  if (error) {
    return (
      <div className="space-y-4 pb-16">
        {back}
        <section role="alert" className="flex flex-col items-center gap-3 border border-border bg-card px-6 py-14 text-center">
          <IconAlertTriangle aria-hidden className="size-8 text-destructive" />
          <h1 className="font-serif text-2xl font-semibold">
            {error === "missing" ? t("userMissing") : t("userLoadError")}
          </h1>
          {error === "failed" ? (
            <Button type="button" variant="outline" onClick={retry}>
              {t("tryAgain")}
            </Button>
          ) : null}
        </section>
      </div>
    );
  }

  if (!user || !token) {
    return (
      <div className="space-y-4 pb-16">
        {back}
        <ProfileSkeleton />
      </div>
    );
  }

  const name = displayName(user);
  const photo = profile?.profile_image || profile?.avatar_url;

  return (
    <div className="space-y-6 pb-16">
      <div className="space-y-3">
        {back}
        <StaffShortcuts />
      </div>

      <div className="flex flex-col gap-6 lg:flex-row">
        <div className="w-full shrink-0 space-y-4 lg:w-[380px]">
          <Card>
            <CardContent className="space-y-5">
              <div className="flex items-start gap-4">
                <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden border border-border bg-secondary text-2xl font-medium text-secondary-foreground">
                  {photo ? (
                    <Image
                      src={resolveMediaSrc(photo) ?? photo}
                      alt=""
                      width={80}
                      height={80}
                      className="size-full object-cover"
                    />
                  ) : (
                    <span aria-hidden>{initials(name)}</span>
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <h1 className="font-serif text-2xl leading-tight font-semibold break-words">{name}</h1>
                  <p className="text-sm break-all text-muted-foreground">@{user.username}</p>
                  {profile ? (
                    <p className="flex items-center gap-1.5 text-sm">
                      <IconAward aria-hidden className="size-4 text-warning" />
                      {t("score", { score: profile.score ?? 0 })}
                    </p>
                  ) : null}
                </div>
              </div>

              <AccessChips user={user} className="flex" />
              <PrivateEmail email={user.email} />

              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                <dt className="text-muted-foreground">{t("dateJoined")}</dt>
                <dd>{formatDay(locale, user.date_joined)}</dd>
                <dt className="text-muted-foreground">{t("groups")}</dt>
                <dd>{user.groups.length ? user.groups.join(", ") : t("none")}</dd>
              </dl>

              {profile ? <ProfileDetails user={{ ...profile, member_since: undefined }} /> : null}
              {profileFailed ? (
                <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border border-destructive/40 p-3 text-sm">
                  {t("profileLoadError")}
                  <Button type="button" size="sm" variant="outline" onClick={retry}>
                    {t("tryAgain")}
                  </Button>
                </div>
              ) : null}

              <Button asChild variant="outline" className={cn(archivalSecondaryButton, "h-11 w-full gap-2")}>
                <Link href={`/users/${encodeURIComponent(user.username)}`}>
                  <IconExternalLink aria-hidden className="size-4" />
                  {t("viewPublicProfile")}
                </Link>
              </Button>
            </CardContent>
          </Card>
          {profile ? <ProfileOrganizations organizations={profile.organizations} /> : null}
        </div>

        <div className="min-w-0 flex-1 space-y-6">
          {canAssign ? (
            <RoleCard key={user.reviewer_role?.role ?? "none"} user={user} token={token} onSaved={retry} />
          ) : null}
          <Card>
            <CardContent>
              <ProfileTabs userId={user.id} username={user.username} displayName={name} accessToken={token} />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
