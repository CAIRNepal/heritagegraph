'use client';

import { Play } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { HgIcon, type HgIconName } from '@/components/hg-icon';
import { Eyebrow, StoryContainer, StoryShell } from '@/components/story/story-chrome';
import { NarratorSheet } from '@/components/story-mode/narrator-sheet';
import { Button } from '@/components/ui/button';
import {
  fetchLibrary,
  searchRecords,
  StoryApiError,
  tellStory,
  type RecordHit,
  type StorySummary,
} from '@/lib/stories/api';
import { forgetProgress, loadProgress, type Progress } from '@/lib/stories/progress';
import { getKey, hasKey, loadSettings, saveSettings, DEFAULTS, type NarratorSettings } from '@/lib/stories/settings';
import { rankVoices } from '@/lib/stories/speech';
import { archivalPrimaryButton, archivalSecondaryButton } from '@/lib/shell-styles';
import { cn } from '@/lib/utils';

const CATEGORIES: { id: string; icon: HgIconName }[] = [
  { id: 'monuments', icon: 'temple' },
  { id: 'festivals', icon: 'festival' },
  { id: 'deities', icon: 'deity' },
  { id: 'persons', icon: 'person' },
  { id: 'guthis', icon: 'community' },
  { id: 'rituals', icon: 'ritual' },
];
const LENGTHS = ['short', 'standard', 'long'] as const;

/** The library (spec 010 D10): stories ready to play first, then "tell a new story". */
export function StoryLibrary({ tellRef }: { tellRef?: string }) {
  const t = useTranslations('storyMode.library');
  const router = useRouter();
  const [stories, setStories] = useState<StorySummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [category, setCategory] = useState('');
  const [length, setLength] = useState('');
  const [q, setQ] = useState('');
  const [progress, setProgress] = useState<Progress[]>([]);
  const [find, setFind] = useState('');
  const [hits, setHits] = useState<RecordHit[]>([]);
  const [telling, setTelling] = useState('');
  const [tellError, setTellError] = useState('');
  const started = useRef(false);
  const [sheet, setSheet] = useState(false);
  const [sheetFocus, setSheetFocus] = useState<'own' | undefined>(undefined);
  const [prefs, setPrefs] = useState<NarratorSettings>(DEFAULTS);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  useEffect(() => {
    setProgress(loadProgress());
    setPrefs(loadSettings());
    if ('speechSynthesis' in window) setVoices(rankVoices(window.speechSynthesis.getVoices()));
  }, []);

  useEffect(() => {
    let live = true;
    setStories(null);
    fetchLibrary({ category, length, q })
      .then((r) => live && (setStories(r), setFailed(false)))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [category, length, q]);

  useEffect(() => {
    const ctl = new AbortController();
    const id = setTimeout(() => void searchRecords(find, ctl.signal).then(setHits).catch(() => undefined), 250);
    return () => {
      clearTimeout(id);
      ctl.abort();
    };
  }, [find]);

  async function tell(ref: string) {
    setTelling(ref);
    setTellError('');
    try {
      const s = loadSettings();
      const narrator =
        s.mode === 'template' || s.mode === 'local'
          ? { provider: 'template' }
          : s.mode === 'own' && getKey()
            ? { provider: s.provider, model: s.model || undefined, key: getKey() }
            : undefined;
      const story = await tellStory({ subject_ref: ref, length: s.length, lens: s.lens, narrator });
      router.push(`/stories/${encodeURIComponent(story.slug)}?autoplay=1`);
    } catch (e) {
      setTelling('');
      setTellError(e instanceof StoryApiError ? e.message : t('tellFailed'));
    }
  }

  // A record page's "Listen to its story" arrives as /stories?tell=<ref>.
  useEffect(() => {
    if (tellRef && !started.current) {
      started.current = true;
      void tell(tellRef);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per arrival
  }, [tellRef]);

  const ownKeySet = prefs.mode === 'own' && hasKey();
  // A new telling falls back to the house narrator when "own" has no key yet.
  const narratorName = ownKeySet
    ? t('ownModelActive', { model: prefs.model || prefs.provider })
    : prefs.mode === 'template'
      ? t('narratorTemplate')
      : prefs.mode === 'local'
        ? t('narratorLocal')
        : t('narratorHouse');
  const hero = stories?.slice(0, 4) ?? [];
  const rest = stories?.slice(4) ?? [];

  return (
    <StoryShell>
      <StoryContainer className="border-b border-story-rule py-12 md:py-16">
        <Eyebrow>{t('eyebrow')}</Eyebrow>
        <h1 className="mt-4 max-w-3xl font-serif text-5xl font-semibold leading-[1.05] md:text-6xl">{t('title')}</h1>
        <p className="mt-4 max-w-2xl text-lg text-story-ink-soft">{t('lead')}</p>
        {/* Who tells a new story, and the way to tell it with the visitor's own key. */}
        <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3">
          <p className="inline-flex items-center gap-2 text-sm text-story-ink-soft" aria-live="polite">
            <HgIcon name="oral-history" size={18} className="text-primary" aria-hidden />
            {t('toldBy', { name: narratorName })}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={cn('gap-2', archivalSecondaryButton)}
            onClick={() => {
              if (prefs.mode !== 'own') setPrefs({ ...prefs, mode: 'own' });
              setSheetFocus('own');
              setSheet(true);
            }}
          >
            <HgIcon name="settings" size={14} aria-hidden />
            {ownKeySet ? t('changeOwnModel') : t('ownModel')}
          </Button>
        </div>
      </StoryContainer>

      {progress.length > 0 && (
        <StoryContainer className="border-b border-story-rule py-6">
          <h2 className="label-caps">{t('continue')}</h2>
          <ul className="mt-3 flex flex-wrap gap-3">
            {progress.map((p) => (
              <li key={p.slug} className="flex items-stretch border border-story-rule bg-story-panel">
                <Link href={`/stories/${encodeURIComponent(p.slug)}?ch=${p.chapter + 1}&s=${p.sentence + 1}&autoplay=1`} className="flex flex-col px-3 py-2 hover:text-primary">
                  <span className="font-semibold">{p.title}</span>
                  <span className="text-xs text-story-ink-soft">{t('chapterOf', { n: p.chapter + 1, of: p.of })}</span>
                </Link>
                <button type="button" aria-label={t('forget', { title: p.title })} onClick={() => { forgetProgress(p.slug); setProgress(loadProgress()); }} className="border-l border-story-rule px-2 text-story-ink-soft hover:text-primary">x</button>
              </li>
            ))}
          </ul>
        </StoryContainer>
      )}

      <div className="border-b border-story-rule">
        <StoryContainer className="flex flex-wrap items-center gap-2 py-4">
          <button type="button" aria-pressed={!category} onClick={() => setCategory('')} className={cn('border px-3 py-1.5 text-sm', !category ? 'border-primary bg-primary text-primary-foreground' : 'border-story-rule hover:border-primary')}>{t('all')}</button>
          {CATEGORIES.map((c) => (
            <button key={c.id} type="button" aria-pressed={category === c.id} onClick={() => setCategory(c.id)} className={cn('flex items-center gap-1.5 border px-3 py-1.5 text-sm', category === c.id ? 'border-primary bg-primary text-primary-foreground' : 'border-story-rule hover:border-primary')}>
              <HgIcon name={c.icon} size={16} /> {t(`category.${c.id}` as never)}
            </button>
          ))}
          <select aria-label={t('length')} value={length} onChange={(e) => setLength(e.target.value)} className="border border-story-rule bg-story-panel px-2 py-1.5 text-sm">
            <option value="">{t('anyLength')}</option>
            {LENGTHS.map((l) => <option key={l} value={l}>{t(`length_${l}` as never)}</option>)}
          </select>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search')} aria-label={t('search')} className="ml-auto w-full border border-story-rule bg-story-panel px-3 py-1.5 text-sm sm:w-64" />
        </StoryContainer>
      </div>

      <StoryContainer className="py-8">
        {failed && <p role="alert" className="text-lg font-semibold">{t('error')}</p>}
        {!failed && stories === null && <p role="status" className="text-story-ink-soft">{t('loading')}</p>}
        {stories?.length === 0 && <p className="text-lg">{t('empty')}</p>}

        {hero.length > 0 && (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {hero.map((s) => <Card key={s.slug} s={s} t={t} />)}
          </ul>
        )}
        {rest.length > 0 && (
          <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {rest.map((s) => <Card key={s.slug} s={s} t={t} />)}
          </ul>
        )}
      </StoryContainer>

      <StoryContainer className="border-t border-story-rule py-10">
        <h2 className="font-serif text-3xl font-semibold">{t('tellNew')}</h2>
        <p className="mt-1 max-w-2xl text-story-ink-soft">{t('tellNewLead')}</p>
        <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder={t('findRecord')} aria-label={t('findRecord')} className="mt-4 w-full max-w-md border border-story-rule bg-story-panel px-3 py-2" />
        {tellError && <p role="alert" className="mt-2 text-sm text-destructive">{tellError}</p>}
        {hits.length > 0 && (
          <ul className="mt-3 grid max-w-2xl gap-2">
            {hits.map((h) => (
              <li key={h.ref} className="flex items-center justify-between gap-3 border border-story-rule bg-story-panel px-3 py-2">
                <span>
                  <span className="block font-semibold">{h.title}</span>
                  <span className="text-xs text-story-ink-soft">{h.category}</span>
                </span>
                <Button type="button" className={archivalPrimaryButton} disabled={telling !== ''} onClick={() => void tell(h.ref)}>
                  {telling === h.ref ? t('telling') : t('listen')}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <Button type="button" variant="outline" className={cn('mt-6', archivalSecondaryButton)} onClick={() => { setSheetFocus(undefined); setSheet(true); }}>
          {t('narratorSettings')}
        </Button>
        <NarratorSheet open={sheet} onOpenChange={setSheet} focus={sheetFocus} settings={prefs} onChange={(n) => { setPrefs(n); saveSettings(n); }} voices={voices} />
      </StoryContainer>
    </StoryShell>
  );
}

function Card({ s, t }: { s: StorySummary; t: ReturnType<typeof useTranslations> }) {
  return (
    <li>
      <Link href={`/stories/${encodeURIComponent(s.slug)}?autoplay=1`} className="group flex h-full flex-col border border-story-rule bg-story-panel hover:border-primary">
        {s.cover ? (
          // eslint-disable-next-line @next/next/no-img-element -- remote Commons images
          <img src={s.cover} alt="" loading="lazy" className="aspect-[16/10] w-full border-b border-story-rule object-cover" />
        ) : (
          <div className="flex aspect-[16/10] items-end border-b border-story-rule p-3">
            <span className="font-serif text-2xl text-story-ink-soft/50">{s.title}</span>
          </div>
        )}
        <div className="flex flex-1 flex-col gap-1 p-4">
          <h3 className="font-serif text-xl font-semibold">{s.title}</h3>
          <p className="text-sm text-story-ink-soft">{t('cardMeta', { minutes: s.minutes, chapters: s.chapter_count, sources: s.source_count })}</p>
          <p className="text-xs text-story-ink-soft">{s.narrator_label}</p>
          <span className="mt-auto flex items-center gap-1.5 pt-3 text-sm font-semibold text-primary">
            <Play className="size-4" aria-hidden /> {t('play')}
          </span>
        </div>
      </Link>
    </li>
  );
}
