'use client';

import { useTranslations } from 'next-intl';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  IconAlertTriangle,
  IconFiles,
  IconLayoutDashboard,
  IconLogout,
  IconMedal,
  IconPencilPlus,
  IconUserCircle,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { archivalSecondaryButton } from '@/lib/shell-styles';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useSession, signIn } from 'next-auth/react';
import { ConfirmActionDialog } from '@/components/confirm-action-dialog';
import { SimpleRankAvatar, tierConfig, TierType } from '@/components/rank-avatar';
import { apiFetch, apiFetchJson, getApiErrorMessage } from '@/lib/api-client';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { getPublicApiUrl } from '@/lib/api-base';
import { dataApiPath } from '@/lib/api-paths';
import { signOutToLanding } from '@/lib/sign-out';

const API_BASE = getPublicApiUrl();

/**
 * Standalone auth component — works anywhere (landing page, dashboard header,
 * etc.) without requiring SidebarProvider.
 */
export default function AuthSection() {
  const { data: session, status } = useSession();
  const [userSlug, setUserSlug] = useState<string | null>(null);
  const [backendInitError, setBackendInitError] = useState<string | null>(null);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);

  // Eagerly fetch slug if it's not in the session
  useEffect(() => {
    if (status === 'authenticated' && session?.accessToken && !session?.user?.slug) {
      const fetchSlug = async () => {
        try {
          if (!API_BASE) {
            setBackendInitError('API is not configured. Set NEXT_PUBLIC_API_URL.');
            return;
          }
          const data = await apiFetchJson<{ slug?: string }>(dataApiPath('user', 'me'), {
            headers: {
              Authorization: `Bearer ${session.accessToken}`,
              Accept: 'application/json',
            },
          });
          if (data.slug) setUserSlug(data.slug);
        } catch (err) {
          setBackendInitError(getApiErrorMessage(err));
        }
      };
      fetchSlug();
    } else if (session?.user?.slug) {
      setUserSlug(session.user.slug);
    }
  }, [status, session]);

  const [userTier, setUserTier] = useState<TierType>('apprentice');

  useEffect(() => {
    if (status !== 'authenticated' || !session?.accessToken || !API_BASE) return;
    let cancelled = false;
    (async () => {
      try {
        const data = await apiFetchJson<{ user_progress?: { tierId?: string } }>(
          `${API_BASE}/data/api/progression/`,
          {
            headers: {
              Authorization: `Bearer ${session.accessToken}`,
              'Content-Type': 'application/json',
            },
          },
        );
        if (cancelled) return;
        const id = data.user_progress?.tierId as TierType | undefined;
        if (id && id in tierConfig) {
          setUserTier(id);
        }
      } catch {
        /* keep default apprentice */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [status, session?.accessToken]);

  const tNav = useTranslations('nav');
  const tAuth = useTranslations('auth');
  const tierInfo = tierConfig[userTier];

  if (!session) {
    // Outline, not the filled primary. As a solid green button this was the
    // heaviest element in the top bar on every page — including the museum and
    // the entry page, which are meant to work fully signed out. Signing in is
    // available, not the point.
    return (
      <Button variant="outline" size="sm" className={cn('shrink-0', archivalSecondaryButton)} onClick={() => signIn('google')}>
        <span className="hidden @[52rem]/header:inline">{tAuth('signInWithGoogle')}</span>
        <span className="@[52rem]/header:hidden">{tAuth('signIn')}</span>
      </Button>
    );
  }

  const userName = session.user?.name || 'User';
  const userEmail = session.user?.email || '';
  const userImage = session.user?.image || '';
  const initials = userName
    .split(' ')
    .map((n) => n[0])
    .join('')
    .toUpperCase();

  return (
    <>
      <ConfirmActionDialog
        open={signOutConfirmOpen}
        onOpenChange={setSignOutConfirmOpen}
        title="Sign out?"
        description="You will be signed out of HeritageGraph on this device and need to sign in again to access your dashboard."
        confirmLabel="Sign out"
        confirmVariant="destructive"
        onConfirm={async () => {
          setSignOutConfirmOpen(false);
          await signOutToLanding();
        }}
      />
      <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {/* Same height as the bar's other controls, with no box: the rank ring
            is the avatar's edge. Hover shows a round tint instead. The name and
            rank it used to print beside the avatar are in the menu it opens. */}
        <Button
          variant="ghost"
          size="icon"
          aria-label={tNav('accountMenu', { name: userName })}
          className="relative size-11 shrink-0 rounded-full border-0 hover:bg-muted"
        >
          <SimpleRankAvatar src={userImage} tier={userTier} size="sm" />
          {/* A server problem is flagged on the button and explained in the
              menu; printed in the bar, it pushed the avatar off the row. */}
          {backendInitError ? (
            <IconAlertTriangle className="absolute -top-1.5 -right-1.5 size-4 rounded-full bg-background text-destructive" aria-hidden="true" />
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56" align="end" sideOffset={4}>
        <DropdownMenuLabel className="p-0 font-normal">
          <div className="flex items-center gap-2 px-2 py-1.5 text-left text-sm">
            <SimpleRankAvatar
              src={userImage}
              tier={userTier}
              size="md"
            />
            <div className="grid flex-1 text-left text-sm leading-tight">
              <span className="truncate font-medium">{userName}</span>
              <span className="text-muted-foreground truncate text-xs">{userEmail}</span>
              <span className={`text-xs font-medium ${tierInfo.ringClass.replace('ring-', 'text-').replace(' dark:ring-', ' dark:text-')}`}>
                {tierInfo.name}
              </span>
            </div>
          </div>
        </DropdownMenuLabel>
        {backendInitError ? (
          <Alert variant="destructive" className="mx-1 my-1 w-auto py-2 text-left">
            <IconAlertTriangle aria-hidden="true" />
            <AlertTitle className="text-xs">Could not reach the server</AlertTitle>
            <AlertDescription className="text-xs">{backendInitError}</AlertDescription>
          </Alert>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem asChild>
            <Link href="/dashboard" className="flex items-center gap-2">
              <IconLayoutDashboard className="h-4 w-4" />
              {tNav('dashboard')}
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href="/contribute" className="flex items-center gap-2">
              <IconPencilPlus className="h-4 w-4" />
              {tNav('contribute')}
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href="/contribute/my-contributions" className="flex items-center gap-2">
              <IconFiles className="h-4 w-4" />
              {tNav('mySubmissions')}
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link
              href={userSlug ? `/users/${userSlug}` : '#'}
              className="flex items-center gap-2"
            >
              <IconUserCircle className="h-4 w-4" />
              View Profile
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href="/progression" className="flex items-center gap-2">
              <IconMedal className="h-4 w-4" />
              Progression
            </Link>
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="flex cursor-pointer items-center gap-2"
          onSelect={(e) => {
            e.preventDefault();
            setSignOutConfirmOpen(true);
          }}
        >
          <IconLogout className="h-4 w-4" />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    </>
  );
}
