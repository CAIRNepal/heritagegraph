'use client';

import { Captions, Pause, Play, SkipBack, SkipForward, Settings2, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { HgIcon } from '@/components/hg-icon';
import { NarratorSheet } from '@/components/story-mode/narrator-sheet';
import { StoryStage } from '@/components/story-mode/story-stage';
import { StoryTranscript } from '@/components/story-mode/story-transcript';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useSentenceNarration } from '@/hooks/use-narration';
import {
  fetchChapter,
  fetchPlan,
  fetchStory,
  markPlayed,
  StoryApiError,
  tellStory,
  type Chapter,
  type Mention,
  type NarratorChoice,
  type PlanReply,
  type Segment,
  type Story,
} from '@/lib/stories/api';
import { buildDeepLink } from '@/lib/stories/deep-link';
import { STORY_GRAMMAR } from '@/lib/stories/grammar.generated';
import { tellLocally } from '@/lib/stories/local-narrator';
import { rememberProgress } from '@/lib/stories/progress';
import {
  addSpend,
  getKey,
  loadSettings,
  overCeiling,
  spendNow,
  saveSettings,
  DEFAULTS,
  type NarratorSettings,
} from '@/lib/stories/settings';
import { spokenYears } from '@/lib/stories/speech';
import { archivalPrimaryButton, archivalSecondaryButton } from '@/lib/shell-styles';
import { cn } from '@/lib/utils';
import { useFormat } from '@/hooks/use-format';

interface Props {
  slug: string;
  startChapter?: number;
  startSentence?: number;
  autoplay?: boolean;
}

interface Saved {
  slug: string;
  chapter: number;
  sentence: number;
}

type Relations = Record<string, { out: string; in: string; order: number; out_person: string }>;
const RELATIONS = STORY_GRAMMAR.relations as unknown as Relations;
const SPEEDS = [0.8, 0.9, 1, 1.1, 1.25, 1.5];

function questionFor(story: Story, ref: string): { question: string; predicate: string } {
  const fact = story.facts.find((f) => f.o === ref);
  const rel = fact ? RELATIONS[fact.p] : undefined;
  if (!fact || !rel) return { question: '', predicate: '' };
  return { question: fact.dir === 'in' ? rel.in : rel.out, predicate: fact.p };
}

export function StoryPlayer({ slug, startChapter = 0, startSentence = 0, autoplay = false }: Props) {
  const t = useTranslations('storyMode.player');
  const { date } = useFormat();
  const [story, setStory] = useState<Story | null>(null);
  const [chapters, setChapters] = useState<Record<number, Chapter>>({});
  const [chIdx, setChIdx] = useState(startChapter);
  const [settings, setSettings] = useState<NarratorSettings>(DEFAULTS);
  const [sheet, setSheet] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<'ceiling' | 'key' | ''>('');
  const [noticeText, setNoticeText] = useState('');
  const [pending, setPending] = useState<number | null>(null);
  const [captions, setCaptions] = useState(false);
  const [ended, setEnded] = useState(false);
  const [cite, setCite] = useState<Segment | null>(null);
  const [trail, setTrail] = useState<{ slug: string; label: string }[]>([]);
  const [opening, setOpening] = useState('');
  const [saved, setSaved] = useState<Saved[]>([]);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const planRef = useRef<PlanReply | null>(null);
  const wantPlay = useRef(autoplay);
  const counted = useRef(false);
  const inflight = useRef(new Set<number>());
  const resumeAt = useRef(startSentence);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => setSettings(loadSettings()), []);
  const update = (next: NarratorSettings) => {
    setSettings(next);
    saveSettings(next);
  };

  const total = story?.chapter_count ?? 0;
  const nextRef = useRef<() => void>(() => undefined);
  const narr = useSentenceNarration({
    rate: settings.rate,
    voiceURI: settings.voiceURI,
    onFinish: () => nextRef.current(),
  });

  const choice = useCallback((): NarratorChoice | undefined => {
    const s = settingsRef.current;
    if (s.mode === 'own' && getKey()) return { provider: s.provider, model: s.model || undefined, key: getKey() };
    return undefined;
  }, []);

  const load = useCallback(
    async (target: string, ch = 0, sentence = 0) => {
      setError('');
      setEnded(false);
      narr.stop();
      try {
        const s = await fetchStory(target);
        const map: Record<number, Chapter> = {};
        s.chapters.forEach((c) => (map[c.order - 1] = c));
        planRef.current = null;
        inflight.current.clear();
        setStory(s);
        setChapters(map);
        setChIdx(Math.min(ch, Math.max(s.chapter_count - 1, 0)));
        resumeAt.current = sentence;
      } catch (e) {
        setError(e instanceof StoryApiError ? e.message : t('loadFailed'));
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- narr.stop is stable
    [t],
  );

  useEffect(() => {
    void load(slug, startChapter, startSentence);
  }, [slug, startChapter, startSentence, load]);

  /** Get chapter `i` (0-based): from the server, or from a model on the visitor's own device. */
  const ensure = useCallback(
    async (i: number) => {
      if (!story || chapters[i] || inflight.current.has(i) || i >= story.chapter_count) return;
      const s = settingsRef.current;
      if (s.mode === 'own' && overCeiling(s)) {
        setNotice('ceiling');
        return;
      }
      inflight.current.add(i);
      setPending(i + 1);
      try {
        let chapter: Chapter;
        if (s.mode === 'local') {
          if (!planRef.current) planRef.current = await fetchPlan(story.subject_ref, story.lens, story.length);
          const plan = planRef.current;
          chapter = (await tellLocally({ baseUrl: s.localUrl, model: s.localModel }, plan, i, plan.template[i])).chapter;
        } else {
          const r = await fetchChapter(story.slug, i + 1, choice(), spendNow(s));
          chapter = r.chapter;
          addSpend(chapter.cost_usd ?? 0);
        }
        setChapters((prev) => ({ ...prev, [i]: chapter }));
      } catch (e) {
        if (e instanceof StoryApiError && e.code === 'ceiling') setNotice('ceiling');
        else if (e instanceof StoryApiError && ['bad_key', 'no_credit', 'busy'].includes(e.code)) {
          setNotice('key');
          setNoticeText(e.message);
        } else setError(e instanceof StoryApiError ? e.message : t('loadFailed'));
      } finally {
        inflight.current.delete(i);
        setPending(null);
      }
    },
    [story, chapters, choice, t],
  );

  // The chapter being listened to, and the one after it, ready ahead of time.
  useEffect(() => {
    void ensure(chIdx);
    if (chapters[chIdx]) void ensure(chIdx + 1);
  }, [chIdx, chapters, ensure]);

  const chapter = chapters[chIdx] ?? null;
  const sentences = useMemo(() => (chapter ? chapter.segments.map((s) => spokenYears(s.text)) : []), [chapter]);

  useEffect(() => {
    if (!chapter) return;
    const start = resumeAt.current;
    resumeAt.current = 0;
    narr.load(sentences, start, wantPlay.current && !notice);
    wantPlay.current = false;
    headingRef.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per chapter
  }, [chapter]);

  nextRef.current = () => {
    if (chIdx + 1 < total) {
      wantPlay.current = true;
      setChIdx(chIdx + 1);
    } else setEnded(true);
  };

  useEffect(() => {
    if (narr.state === 'playing' && !counted.current && story) {
      counted.current = true;
      markPlayed(story.slug);
    }
  }, [narr.state, story]);

  // Deep link and "continue listening" position.
  useEffect(() => {
    if (!story) return;
    window.history.replaceState(null, '', buildDeepLink(story.slug, chIdx, narr.index));
    rememberProgress({ slug: story.slug, title: story.title, chapter: chIdx, sentence: narr.index, of: story.chapter_count });
  }, [story, chIdx, narr.index]);

  // Lock-screen and headset controls.
  useEffect(() => {
    if (!story || typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({ title: chapter?.title ?? story.title, artist: story.title, album: 'HeritageGraph' });
    navigator.mediaSession.setActionHandler('play', narr.play);
    navigator.mediaSession.setActionHandler('pause', narr.pause);
    navigator.mediaSession.setActionHandler('previoustrack', () => goChapter(chIdx - 1));
    navigator.mediaSession.setActionHandler('nexttrack', () => goChapter(chIdx + 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- handlers read current state through narr and chIdx
  }, [story, chapter, narr.play, narr.pause, chIdx]);

  function goChapter(i: number) {
    if (i < 0 || i >= total) return;
    wantPlay.current = narr.state === 'playing';
    setEnded(false);
    setChIdx(i);
  }

  const onKey = (e: React.KeyboardEvent) => {
    const el = e.target as HTMLElement;
    if (['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(el.tagName) && e.key === ' ') return;
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName)) return;
    if (e.key === ' ') (e.preventDefault(), narr.toggle());
    else if (e.key === 'ArrowRight') narr.next();
    else if (e.key === 'ArrowLeft') narr.prev();
    else if (e.key === ']') goChapter(chIdx + 1);
    else if (e.key === '[') goChapter(chIdx - 1);
    else if (e.key.toLowerCase() === 't') document.getElementById('threads')?.focus();
  };

  // Threads: what has been spoken so far, each worded by the grammar.
  const threads = useMemo(() => {
    if (!story) return [];
    const seen = new Map<string, { ref: string; label: string; question: string; predicate: string }>();
    for (let ci = 0; ci <= chIdx; ci++) {
      const c = chapters[ci];
      if (!c) continue;
      c.segments.forEach((seg, si) => {
        if (ci === chIdx && si > narr.index) return;
        for (const m of seg.mentions) {
          if (m.ref === story.subject_ref || seen.has(m.ref)) continue;
          seen.set(m.ref, { ref: m.ref, label: m.label, ...questionFor(story, m.ref) });
        }
      });
    }
    return [...seen.values()];
  }, [story, chapters, chIdx, narr.index]);

  async function pullThread(ref: string, label: string, predicate: string) {
    if (!story) return;
    narr.stop();
    setCite(null);
    const here: Saved = { slug: story.slug, chapter: chIdx, sentence: narr.index };
    try {
      const s = settingsRef.current;
      const narrator: NarratorChoice | undefined =
        s.mode === 'template' || s.mode === 'local' ? { provider: 'template' } : choice();
      const next = await tellStory({
        subject_ref: ref,
        parent: story.slug,
        via_predicate: predicate,
        length: s.length,
        lens: s.lens,
        narrator,
        spend: spendNow(s),
      });
      addSpend(next.cost_usd ?? 0);
      const map: Record<number, Chapter> = {};
      next.chapters.forEach((c) => (map[c.order - 1] = c));
      setSaved((st) => [...st, here]);
      setTrail((tr) => (tr.length ? [...tr, { slug: next.slug, label }] : [{ slug: story.slug, label: story.title }, { slug: next.slug, label }]));
      planRef.current = null;
      inflight.current.clear();
      counted.current = false;
      wantPlay.current = true;
      setOpening(next.opening ?? '');
      setStory(next);
      setChapters(map);
      setChIdx(0);
      setEnded(false);
    } catch (e) {
      if (e instanceof StoryApiError && e.code === 'ceiling') setNotice('ceiling');
      else if (e instanceof StoryApiError && ['bad_key', 'no_credit', 'busy'].includes(e.code)) {
        setNotice('key');
        setNoticeText(e.message);
      } else setError(e instanceof StoryApiError ? e.message : t('loadFailed'));
    }
  }

  async function back() {
    const prev = saved[saved.length - 1];
    if (!prev) return;
    setSaved((s) => s.slice(0, -1));
    setTrail((tr) => (tr.length > 2 ? tr.slice(0, -1) : []));
    setOpening('');
    counted.current = false;
    await load(prev.slug, prev.chapter, prev.sentence);
  }

  if (error && !story) {
    return (
      <div role="alert" className="mx-auto max-w-2xl px-6 py-20">
        <p className="font-serif text-2xl font-semibold">{error}</p>
        <Button asChild className={cn('mt-6', archivalSecondaryButton)} variant="outline">
          <Link href="/stories">{t('allStories')}</Link>
        </Button>
      </div>
    );
  }
  if (!story) return <p role="status" className="px-6 py-20 text-center text-muted-foreground">{t('loading')}</p>;

  const visible = Object.entries(chapters).sort(([a], [b]) => Number(a) - Number(b)).map(([, c]) => c);
  const caption = captions && chapter ? chapter.segments[narr.index]?.text ?? null : null;
  const playing = narr.state === 'playing';
  const visited = new Set([story.subject_ref, ...trail.map((x) => x.slug)]);
  const whereNext = story.facts
    .filter((f) => f.o && !visited.has(f.o) && RELATIONS[f.p])
    .sort((a, b) => RELATIONS[a.p].order - RELATIONS[b.p].order)
    .filter((f, i, all) => all.findIndex((x) => x.o === f.o) === i)
    .slice(0, 3);

  return (
    <div onKeyDown={onKey} className="mx-auto max-w-[1400px] px-5 pb-32 pt-8 md:px-12">
      <nav aria-label={t('trail')} className="mb-4 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <Link href="/stories" className="underline decoration-primary decoration-1 underline-offset-[3px]">{t('allStories')}</Link>
        {(trail.length ? trail : [{ slug: story.slug, label: story.title }]).map((x, i, all) => (
          <span key={`${x.slug}-${i}`} className="flex items-center gap-2">
            <span aria-hidden>/</span>
            <span aria-current={i === all.length - 1 ? 'page' : undefined} className={cn(i === all.length - 1 && 'font-semibold text-foreground')}>{x.label}</span>
          </span>
        ))}
        {saved.length > 0 && (
          <Button type="button" variant="outline" size="sm" className={archivalSecondaryButton} onClick={back}>
            <Undo2 className="size-4" aria-hidden /> {t('backToStory')}
          </Button>
        )}
      </nav>

      <header className="mb-6">
        <p className="label-caps text-primary">{story.category ? t(`category.${story.category}` as never) : t('storyLabel')}</p>
        <h1 className="font-serif text-4xl font-semibold md:text-5xl">{story.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t('meta', { minutes: story.minutes, chapters: story.chapter_count, sources: story.source_count })} · {story.narrator_label}
        </p>
        {story.stale && <p role="status" className="mt-2 border border-border px-3 py-2 text-sm">{t('stale')}</p>}
        {opening && <p className="mt-3 font-serif text-lg italic">{opening}</p>}
      </header>

      {notice === 'ceiling' && (
        <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 border border-primary p-3 text-sm">
          <span>{t('ceilingHit', { amount: settings.ceilingUsd.toFixed(2) })}</span>
          <Button type="button" className={archivalPrimaryButton} onClick={() => { update({ ...settings, ceilingUsd: settings.ceilingUsd + 0.05 }); setNotice(''); }}>{t('ceilingRaise')}</Button>
          <Button type="button" variant="outline" className={archivalSecondaryButton} onClick={() => { update({ ...settings, mode: 'house' }); setNotice(''); }}>{t('ceilingHouse')}</Button>
        </div>
      )}
      {notice === 'key' && (
        <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 border border-primary p-3 text-sm">
          <span>{noticeText}</span>
          <Button type="button" className={archivalPrimaryButton} onClick={() => { setNotice(''); setSheet(true); }}>{t('openSetup')}</Button>
          <Button type="button" variant="outline" className={archivalSecondaryButton} onClick={() => { update({ ...settings, mode: 'template' }); setNotice(''); }}>{t('usePlain')}</Button>
        </div>
      )}
      {error && <p role="alert" className="mb-4 text-sm text-destructive">{error}</p>}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="lg:sticky lg:top-6 lg:self-start">
          <StoryStage story={story} chapter={chapter} sentence={narr.index} playing={playing} caption={caption} />
        </div>
        <div className="space-y-8">
          <div aria-live="polite" className="sr-only">{chapter ? t('announceChapter', { n: chIdx + 1, title: chapter.title }) : ''}</div>
          <StoryTranscript
            chapters={visible}
            current={{ chapter: chIdx, sentence: narr.index }}
            pending={pending}
            onThread={(m: Mention) => {
              const q = questionFor(story, m.ref);
              void pullThread(m.ref, m.label, q.predicate);
            }}
            onCite={setCite}
            onSeek={(ci, si) => { wantPlay.current = true; if (ci === chIdx) narr.jump(si); else { resumeAt.current = si; setChIdx(ci); } }}
            headingRef={headingRef}
          />

          <section aria-labelledby="threads-h" className="border-t border-border pt-4">
            <h2 id="threads-h" tabIndex={-1} className="label-caps flex items-center gap-2 outline-none">
              <HgIcon name="graph" size={16} /> {t('threads')}
            </h2>
            {threads.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">{t('threadsEmpty')}</p>
            ) : (
              <ul id="threads" tabIndex={-1} className="mt-2 flex flex-wrap gap-2 outline-none">
                {threads.map((th) => (
                  <li key={th.ref}>
                    <button
                      type="button"
                      onClick={() => void pullThread(th.ref, th.label, th.predicate)}
                      className="flex flex-col items-start border border-border px-3 py-2 text-left hover:border-primary"
                    >
                      <span className="text-sm font-semibold">{t('tellMeAbout', { name: th.label })}</span>
                      {th.question && <span className="text-xs text-muted-foreground">{th.question}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label={t('howTold')} className="border-t border-border pt-4">
              <details className="text-sm">
                <summary className="cursor-pointer font-semibold">{t('howTold')}</summary>
                <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
                  <dt className="text-muted-foreground">{t('howNarrator')}</dt><dd>{story.narrator_label}</dd>
                  <dt className="text-muted-foreground">{t('howPlan')}</dt><dd>{story.plan.beats.map((b) => b.title).join(' > ')}</dd>
                  <dt className="text-muted-foreground">{t('howFacts')}</dt><dd>{story.facts.length}</dd>
                  <dt className="text-muted-foreground">{t('howVersion')}</dt><dd>{story.prompt_version}</dd>
                  <dt className="text-muted-foreground">{t('howDate')}</dt><dd>{date(story.created_at)}</dd>
                </dl>
                <Button asChild variant="outline" className={cn('mt-3', archivalSecondaryButton)}>
                  <Link href={`/heritage/${encodeURIComponent(story.subject_ref)}`}>{t('openRecord')}</Link>
                </Button>
              </details>
          </section>

          {ended && (
            <section aria-labelledby="next-h" className="border border-border bg-accent p-5">
              <h2 id="next-h" className="font-serif text-2xl font-semibold">{t('whereNext')}</h2>
              <ul className="mt-3 grid gap-2">
                {whereNext.map((f) => (
                  <li key={f.o}>
                    <button type="button" onClick={() => void pullThread(f.o as string, f.o_label ?? '', f.p)} className="flex w-full flex-col items-start border border-border bg-background px-3 py-2 text-left hover:border-primary">
                      <span className="font-semibold">{t('tellMeAbout', { name: f.o_label ?? '' })}</span>
                      <span className="text-xs text-muted-foreground">{f.dir === 'in' ? RELATIONS[f.p].in : RELATIONS[f.p].out}</span>
                    </button>
                  </li>
                ))}
                {whereNext.length === 0 && <li className="text-sm text-muted-foreground">{t('nothingNext')}</li>}
              </ul>
            </section>
          )}
        </div>
      </div>

      <div role="group" aria-label={t('transport')} className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-3 px-5 py-3 md:px-12">
          <Button type="button" variant="outline" size="icon" aria-label={t('prevSentence')} onClick={narr.prev}><SkipBack className="size-4" aria-hidden /></Button>
          <Button type="button" size="icon" className={archivalPrimaryButton} aria-label={playing ? t('pause') : t('play')} onClick={narr.toggle} disabled={!chapter}>
            {playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
          </Button>
          <Button type="button" variant="outline" size="icon" aria-label={t('nextSentence')} onClick={narr.next}><SkipForward className="size-4" aria-hidden /></Button>

          <ol className="flex min-w-32 flex-1 items-center gap-1" aria-label={t('chapters')}>
            {Array.from({ length: total }, (_, i) => (
              <li key={i} className="flex-1">
                <button
                  type="button"
                  onClick={() => goChapter(i)}
                  aria-label={t('goToChapter', { n: i + 1 })}
                  aria-current={i === chIdx ? 'step' : undefined}
                  className={cn('h-2 w-full border border-border', i < chIdx ? 'bg-primary' : i === chIdx ? 'bg-primary/60' : chapters[i] ? 'bg-muted' : 'bg-background')}
                />
              </li>
            ))}
          </ol>

          <label className="flex items-center gap-1 text-sm">
            <span className="sr-only">{t('speed')}</span>
            <select value={settings.rate} onChange={(e) => update({ ...settings, rate: Number(e.target.value) })} className="border border-border bg-background px-1 py-1 text-sm">
              {SPEEDS.map((r) => <option key={r} value={r}>{r}x</option>)}
            </select>
          </label>
          <Button type="button" variant="outline" size="icon" aria-pressed={captions} aria-label={t('captions')} onClick={() => setCaptions((c) => !c)}><Captions className="size-4" aria-hidden /></Button>
          <Button type="button" variant="outline" size="icon" aria-label={t('narratorSettings')} onClick={() => setSheet(true)}><Settings2 className="size-4" aria-hidden /></Button>
        </div>
        {!narr.supported && <p className="px-5 pb-2 text-xs text-muted-foreground md:px-12">{t('noSpeech')}</p>}
      </div>

      <NarratorSheet open={sheet} onOpenChange={setSheet} settings={settings} onChange={update} voices={narr.voices} />

      <Sheet open={cite !== null} onOpenChange={(o) => !o && setCite(null)}>
        <SheetContent side="right">
          <SheetHeader>
            <SheetTitle className="font-serif text-xl">{t('sourcesTitle')}</SheetTitle>
            <SheetDescription>{cite?.text}</SheetDescription>
          </SheetHeader>
          <ul className="space-y-3 px-4 text-sm">
            {cite?.facts.map((id) => {
              const f = story.facts.find((x) => x.id === id);
              const names = (f?.sources ?? []).map((sid) => story.sources.find((s) => s.id === sid)?.title).filter(Boolean);
              return (
                <li key={id} className="border-t border-border pt-2">
                  <p className="font-semibold">{f?.o_label || f?.value || f?.label}</p>
                  <p className="text-muted-foreground">{names.length ? names.join('; ') : t('noSourceNamed')}</p>
                  {f?.confidence && f.confidence !== 'certain' && <p className="text-xs">{t('confidence', { level: f.confidence })}</p>}
                </li>
              );
            })}
          </ul>
        </SheetContent>
      </Sheet>
    </div>
  );
}
