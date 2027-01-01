'use client';

import { IconAlertTriangle, IconLogin2 } from '@tabler/icons-react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import { AccessDenied } from '@/components/access-denied';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { UserRolesContext, useUserRolesProvider } from '@/hooks/use-user-roles';

export default function PlatformAdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const t = useTranslations('platformAdmin.gate');
  const { data: session, status: sessionStatus } = useSession();
  const roles = useUserRolesProvider();

  const canAccess =
    roles.isStaff ||
    (!!roles.reviewerRole?.is_active && !!roles.reviewerRole?.can_manage_roles);

  // Roles are read again whenever the session refreshes, e.g. on returning to
  // the tab. Unmounting the page for that would throw away unsaved choices.
  const [admitted, setAdmitted] = useState(false);
  useEffect(() => {
    if (sessionStatus === 'unauthenticated') setAdmitted(false);
    else if (!roles.isLoading && !roles.error) setAdmitted(canAccess);
  }, [sessionStatus, roles.isLoading, roles.error, canAccess]);

  if (session && admitted) {
    return (
      <UserRolesContext.Provider value={roles}>
        {children}
      </UserRolesContext.Provider>
    );
  }

  if (sessionStatus === 'loading' || roles.isLoading || (session && canAccess)) {
    return (
      <div role="status" className="mx-auto w-full max-w-5xl space-y-5 pt-2">
        <span className="sr-only">{t('checking')}</span>
        <div aria-hidden className="space-y-5">
          <Skeleton className="h-10 w-40 motion-reduce:animate-none" />
          <Skeleton className="h-11 w-full motion-reduce:animate-none" />
          <Skeleton className="h-80 w-full motion-reduce:animate-none" />
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <section className="mx-auto flex max-w-lg flex-col items-center gap-4 border border-border bg-card px-6 py-14 text-center">
        <IconLogin2 aria-hidden className="size-8 text-muted-foreground" />
        <h1 className="font-serif text-2xl font-semibold">{t('signInTitle')}</h1>
        <p className="text-muted-foreground">{t('signInBody')}</p>
        <Button asChild className="h-11 px-5">
          <Link href="/api/auth/signin">{t('signIn')}</Link>
        </Button>
      </section>
    );
  }

  // A failed check says nothing about the person's access, so it is not a refusal.
  if (roles.error) {
    return (
      <section
        role="alert"
        className="mx-auto flex max-w-lg flex-col items-center gap-4 border border-border bg-card px-6 py-14 text-center"
      >
        <IconAlertTriangle aria-hidden className="size-8 text-destructive" />
        <h1 className="font-serif text-2xl font-semibold">{t('errorTitle')}</h1>
        <p className="text-muted-foreground">{roles.error}</p>
        <Button type="button" variant="outline" className="h-11 px-5" onClick={() => void roles.refetch()}>
          {t('tryAgain')}
        </Button>
      </section>
    );
  }

  return (
    <AccessDenied requiredRole="staff" userEmail={session.user?.email ?? null} />
  );
}
