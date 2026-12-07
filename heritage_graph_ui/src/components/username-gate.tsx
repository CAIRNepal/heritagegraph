'use client';

/**
 * One-time "choose your username" step for people who just signed up.
 *
 * New accounts start with a username derived from their email. The backend
 * reports `username_chosen: false` for those, and only those: every account that
 * existed before this step was marked chosen by migration, so existing users are
 * never asked. The dialog can be closed ("Decide later" / the X) and is then
 * hidden for the rest of the browser session; "Keep" accepts the suggestion.
 */

import * as React from 'react';
import { useSession } from 'next-auth/react';
import { IconAlertCircle, IconCircleCheck, IconLoader2, IconUser } from '@tabler/icons-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { apiFetchJson } from '@/lib/api-client';
import { getPublicApiUrl } from '@/lib/api-base';
import { useUpdateUsername } from '@/hooks/useUpdateUsername';

const API_BASE = getPublicApiUrl();
const DEFER_KEY = 'hg_username_deferred';
const CHECK_DELAY_MS = 350;

interface UsernameState {
  username: string;
  username_chosen: boolean;
}

type CheckState =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'ok' }
  | { status: 'bad'; reason: string };

export function UsernameGate() {
  const { data: session } = useSession();
  const { updateUsername } = useUpdateUsername();
  const token = session?.accessToken;

  const [open, setOpen] = React.useState(false);
  const [current, setCurrent] = React.useState('');
  const [value, setValue] = React.useState('');
  const [check, setCheck] = React.useState<CheckState>({ status: 'idle' });
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const authHeaders = React.useMemo(
    () => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }),
    [token],
  );

  // Ask the backend once per session whether this user still needs to choose.
  React.useEffect(() => {
    if (!token || !API_BASE) return;
    try {
      if (sessionStorage.getItem(DEFER_KEY)) return;
    } catch {
      /* sessionStorage unavailable: just show it */
    }
    let cancelled = false;
    apiFetchJson<UsernameState>(`${API_BASE}/user/username/`, { headers: authHeaders })
      .then((state) => {
        if (cancelled || state.username_chosen) return;
        setCurrent(state.username);
        setValue(state.username);
        setCheck({ status: 'ok' });
        setOpen(true);
      })
      .catch(() => {
        /* best effort: never block the app because this lookup failed */
      });
    return () => {
      cancelled = true;
    };
  }, [token, authHeaders]);

  // Live availability check, debounced, with stale responses ignored.
  React.useEffect(() => {
    if (!open) return;
    const candidate = value.trim();
    if (candidate === current) {
      setCheck({ status: 'ok' });
      return;
    }
    if (!candidate) {
      setCheck({ status: 'idle' });
      return;
    }
    setCheck({ status: 'checking' });
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      apiFetchJson<{ available: boolean; reason: string | null }>(
        `${API_BASE}/user/username/check/?username=${encodeURIComponent(candidate)}`,
        { headers: authHeaders, signal: ctrl.signal },
      )
        .then((r) =>
          setCheck(r.available ? { status: 'ok' } : { status: 'bad', reason: r.reason ?? 'Not available.' }),
        )
        .catch(() => {
          if (!ctrl.signal.aborted) setCheck({ status: 'idle' });
        });
    }, CHECK_DELAY_MS);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [value, current, open, authHeaders]);

  async function save(name: string) {
    setSaving(true);
    setError(null);
    try {
      await updateUsername(name);
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save your username. Try again.');
    } finally {
      setSaving(false);
    }
  }

  function defer() {
    try {
      sessionStorage.setItem(DEFER_KEY, '1');
    } catch {
      /* ignore */
    }
    setOpen(false);
  }

  const canSave = check.status === 'ok' && value.trim().length > 0 && !saving;
  const describedBy = 'username-gate-status';

  return (
    <Dialog open={open} onOpenChange={(next) => !next && defer()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <IconUser className="h-5 w-5 text-primary" aria-hidden />
            Choose your username
          </DialogTitle>
          <DialogDescription>
            This is how you appear on contributions and in reviews. We picked{' '}
            <strong>{current}</strong> from your email; change it or keep it.
          </DialogDescription>
        </DialogHeader>

        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSave) void save(value.trim());
          }}
        >
          <Label htmlFor="username-gate-input">Username</Label>
          <div className="relative">
            <Input
              id="username-gate-input"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={30}
              aria-invalid={check.status === 'bad'}
              aria-describedby={describedBy}
              className="pr-9"
            />
            <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center">
              {check.status === 'checking' && (
                <IconLoader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden />
              )}
              {check.status === 'ok' && <IconCircleCheck className="h-4 w-4 text-primary" aria-hidden />}
              {check.status === 'bad' && <IconAlertCircle className="h-4 w-4 text-destructive" aria-hidden />}
            </span>
          </div>
          <p
            id={describedBy}
            role="status"
            className={
              check.status === 'bad' ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'
            }
          >
            {check.status === 'bad'
              ? check.reason
              : check.status === 'ok'
                ? value.trim() === current
                  ? 'This is your current username.'
                  : 'Available.'
                : check.status === 'checking'
                  ? 'Checking…'
                  : '3–30 letters, numbers, underscores or dashes.'}
          </p>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}

          <DialogFooter className="mt-2 gap-2 sm:justify-between">
            <Button type="button" variant="ghost" onClick={defer} disabled={saving}>
              Decide later
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => save(current)} disabled={saving}>
                Keep {current}
              </Button>
              <Button type="submit" disabled={!canSave || value.trim() === current}>
                {saving ? 'Saving…' : 'Save username'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
