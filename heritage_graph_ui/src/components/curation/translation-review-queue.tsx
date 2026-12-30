'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { AccessDenied } from '@/components/access-denied';
import { HgIcon } from '@/components/hg-icon';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useFormat } from '@/hooks/use-format';
import { useUserRoles } from '@/hooks/use-user-roles';
import { getApiErrorMessage } from '@/lib/api-client';
import { contentLangProps, languageInfo } from '@/lib/languages';
import { archivalPrimaryButton, archivalSecondaryButton } from '@/lib/shell-styles';
import {
  STATUS_FILTERS,
  decideSuggestion,
  fetchSuggestions,
  lengthLooksOff,
  reviewErrorKey,
  type StatusFilter,
  type TranslationSuggestion,
} from '@/lib/translation-review';
import { cn } from '@/lib/utils';

/**
 * The reviewer's queue of proposed translations (ADR 0003). Each card sets the
 * record's own text beside the proposed one, both in their own language and
 * direction, so a right-to-left source (Ottoman Turkish) reads correctly.
 * Accepting is the only thing that publishes a translation.
 */
export function TranslationReviewQueue() {
  const t = useTranslations('translationReview');
  const { data: session } = useSession();
  const { isReviewer } = useUserRoles();
  const [filter, setFilter] = useState<StatusFilter>('pending');
  const [items, setItems] = useState<TranslationSuggestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<string | null>(null);

  const token = (session as { accessToken?: string } | null)?.accessToken;

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setFailed(null);
    try {
      setItems(await fetchSuggestions(filter, token));
    } catch (err) {
      setFailed(getApiErrorMessage(err, t('loadError')));
    } finally {
      setLoading(false);
    }
  }, [filter, token, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const decided = (done: TranslationSuggestion) =>
    setItems((prev) =>
      filter === 'pending' ? prev.filter((s) => s.id !== done.id) : prev.map((s) => (s.id === done.id ? done : s)),
    );

  // Hooks above run on every render; the gate returns after them.
  if (!isReviewer) {
    return <AccessDenied requiredRole="reviewer" userEmail={session?.user?.email} />;
  }

  return (
    <div className="space-y-6">
      <header className="space-y-2 border-b border-border pb-5">
        <p className="label-caps flex items-center gap-2 text-muted-foreground">
          <HgIcon name="language" size={16} />
          {t('eyebrow')}
        </p>
        <h1 className="font-serif text-3xl font-semibold">{t('title')}</h1>
        <p className="max-w-[65ch] text-muted-foreground">{t('description')}</p>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label={t('filterLabel')} className="inline-flex border border-border text-sm">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={cn(
                'h-10 px-4 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                filter === f ? 'bg-foreground font-medium text-background' : 'hover:underline',
              )}
            >
              {t(`filters.${f}`)}
            </button>
          ))}
        </div>
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {loading ? t('loading') : t('count', { count: items.length })}
        </p>
      </div>

      {failed ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 border border-destructive/40 p-4 text-sm">
          <span className="flex-1">{failed}</span>
          <Button type="button" className={archivalSecondaryButton} onClick={() => void load()}>
            {t('retry')}
          </Button>
        </div>
      ) : null}

      {!loading && !failed && items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 border border-dashed border-border p-10 text-center text-muted-foreground">
          <HgIcon name="language" size={32} />
          <p>{filter === 'pending' ? t('empty.pending') : t('empty.other')}</p>
        </div>
      ) : null}

      <ul className="space-y-5">
        {items.map((s) => (
          <SuggestionCard
            key={s.id}
            suggestion={s}
            token={token}
            username={session?.user?.username ?? ''}
            onDecided={decided}
          />
        ))}
      </ul>
    </div>
  );
}

function SuggestionCard({
  suggestion: s,
  token,
  username,
  onDecided,
}: {
  suggestion: TranslationSuggestion;
  token: string | undefined;
  username: string;
  onDecided: (done: TranslationSuggestion) => void;
}) {
  const t = useTranslations('translationReview');
  const { dateTime } = useFormat();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'accept' | 'reject' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const target = languageInfo(s.language);
  const source = languageInfo(s.source_language || 'en');
  const pending = s.status === 'pending';
  const own = Boolean(username) && s.created_by === username;
  const slotLabel = t.has(`fields.${s.slot}`) ? t(`fields.${s.slot}`) : s.slot.replace(/_/g, ' ');

  const decide = async (decision: 'accept' | 'reject') => {
    setBusy(decision);
    setProblem(null);
    try {
      const done = await decideSuggestion(s.id, decision, note.trim(), token);
      toast.success(t(decision === 'accept' ? 'acceptedToast' : 'rejectedToast'));
      onDecided(done);
    } catch (err) {
      setProblem(t(`errors.${reviewErrorKey(err)}`));
    } finally {
      setBusy(null);
    }
  };

  return (
    <li className="border border-border bg-card" data-suggestion-id={s.id}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border p-4">
        <div className="min-w-0">
          <h2 className="font-serif text-xl font-semibold">{s.record_name || s.ref}</h2>
          <p className="mt-0.5 font-mono text-xs text-muted-foreground">{s.ref}</p>
        </div>
        <ul className="flex flex-wrap items-center gap-1.5 text-xs">
          <li className="border border-border px-2 py-1">{slotLabel}</li>
          <li className="border border-border px-2 py-1">
            <span lang={target.code} dir={target.dir}>
              {target.native}
            </span>
          </li>
          <li
            className={cn(
              'px-2 py-1',
              s.origin === 'machine' ? 'bg-foreground text-background' : 'border border-border',
            )}
          >
            {s.origin === 'machine' ? t('origin.machine', { engine: s.engine || '?' }) : t('origin.human')}
          </li>
          {!pending ? (
            <li className="border border-foreground px-2 py-1 font-medium">{t(`status.${s.status}`)}</li>
          ) : null}
        </ul>
      </div>

      <div className="grid gap-px bg-border md:grid-cols-2">
        <section className="space-y-1.5 bg-card p-4" aria-label={t('source')}>
          <h3 className="label-caps text-muted-foreground">
            {t('source')} · {source.name}
          </h3>
          <p {...contentLangProps(s.source_language || 'en')} className="whitespace-pre-wrap">
            {s.source_text}
          </p>
        </section>
        <section className="space-y-1.5 bg-card p-4" aria-label={t('suggested')}>
          <h3 className="label-caps text-muted-foreground">
            {t('suggested')} · {target.name}
          </h3>
          <p {...contentLangProps(s.language)} className="whitespace-pre-wrap">
            {s.text}
          </p>
        </section>
      </div>

      <div className="space-y-3 border-t border-border p-4">
        {pending && lengthLooksOff(s.source_text, s.text) ? (
          <p className="flex items-center gap-2 text-sm text-destructive">
            <HgIcon name="help" size={16} />
            {t('lengthWarning')}
          </p>
        ) : null}

        <p className="text-sm text-muted-foreground">
          {t('suggestedBy', { name: s.created_by ?? t('unknownUser'), date: dateTime(s.created_at) })}
        </p>

        {pending ? (
          <>
            <div className="space-y-1.5">
              <Label htmlFor={`note-${s.id}`}>{t('noteLabel')}</Label>
              <Textarea
                id={`note-${s.id}`}
                rows={2}
                value={note}
                maxLength={2000}
                placeholder={t('notePlaceholder')}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            {own ? <p className="text-sm text-muted-foreground">{t('ownHint')}</p> : null}
            {problem ? (
              <p role="alert" className="text-sm text-destructive">
                {problem}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                className={archivalPrimaryButton}
                disabled={busy !== null}
                onClick={() => void decide('accept')}
              >
                {busy === 'accept' ? t('working') : t('accept')}
              </Button>
              <Button
                type="button"
                className={archivalSecondaryButton}
                disabled={busy !== null}
                onClick={() => void decide('reject')}
              >
                {busy === 'reject' ? t('working') : t('reject')}
              </Button>
            </div>
          </>
        ) : (
          <div className="space-y-1 text-sm">
            <p>
              {t('decidedBy', {
                status: t(`status.${s.status}`),
                name: s.reviewed_by ?? t('unknownUser'),
                date: s.reviewed_at ? dateTime(s.reviewed_at) : '',
              })}
            </p>
            {s.review_note ? <p className="whitespace-pre-wrap text-muted-foreground">{s.review_note}</p> : null}
          </div>
        )}
      </div>
    </li>
  );
}
