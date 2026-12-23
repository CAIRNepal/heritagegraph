'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';

import { HgIcon } from '@/components/hg-icon';
import { ByokSettingsDialog } from '@/components/llm/ByokSettingsDialog';
import { useByokErrorMessage } from '@/components/llm/use-byok-error-message';
import { Button } from '@/components/ui/button';
import { byokChat } from '@/lib/llm/byok-client';
import { activeByokConfig, useByokStore } from '@/lib/llm/byok-store';
import { archivalPrimaryButton, archivalSecondaryButton, archivalTextLink } from '@/lib/shell-styles';
import type { Story } from '@/lib/stories/build-story';
import {
  splitCitations,
  STORY_INSTRUCTION_MAX,
  storyFacts,
  storySystemPrompt,
  storyUserPrompt,
} from '@/lib/stories/story-prompt';
import { cn } from '@/lib/utils';

import { Chip } from './story-chrome';

interface StoryAiRetellingProps {
  story: Story;
}

interface Retelling {
  text: string;
  model: string;
  locale: string;
  instruction: string;
  createdAt: string;
}

const CACHE_PREFIX = 'hg_story_retelling:';

function readCache(id: string): Retelling | null {
  try {
    const raw = window.localStorage.getItem(CACHE_PREFIX + id);
    return raw ? (JSON.parse(raw) as Retelling) : null;
  } catch {
    return null;
  }
}

function writeCache(id: string, value: Retelling | null) {
  try {
    if (value) window.localStorage.setItem(CACHE_PREFIX + id, JSON.stringify(value));
    else window.localStorage.removeItem(CACHE_PREFIX + id);
  } catch {
    /* storage unavailable: the retelling lasts for this page only */
  }
}

/**
 * An optional prose retelling of a story, written by the visitor's own model
 * (bring your own key) from the story's numbered facts. It runs in the
 * browser: neither the key nor the retelling is sent to HeritageGraph. It is
 * labelled as machine-written and unreviewed, and every sentence cites facts.
 */
export function StoryAiRetelling({ story }: StoryAiRetellingProps) {
  const t = useTranslations('byok.story');
  const locale = useLocale();
  const errorMessage = useByokErrorMessage();
  const config = useByokStore((s) => activeByokConfig(s));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [instruction, setInstruction] = useState('');
  const [result, setResult] = useState<Retelling | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const factsRef = useRef<HTMLDetailsElement | null>(null);

  const facts = useMemo(() => storyFacts(story), [story]);
  const factText = useMemo(() => new Map(facts.map((f) => [f.id, f.text])), [facts]);
  const storyId = story.focus.id;

  useEffect(() => {
    setResult(readCache(storyId));
    setError(null);
    return () => abortRef.current?.abort();
  }, [storyId]);

  const generate = async () => {
    if (!config) {
      setSettingsOpen(true);
      return;
    }
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setBusy(true);
    setError(null);
    try {
      const text = await byokChat({
        config,
        system: storySystemPrompt(locale),
        messages: [{ role: 'user', content: storyUserPrompt(story, facts, instruction) }],
        maxTokens: 900,
        temperature: 0.4,
        signal: ac.signal,
      });
      const value: Retelling = {
        text,
        model: config.model,
        locale,
        instruction: instruction.trim(),
        createdAt: new Date().toISOString(),
      };
      setResult(value);
      writeCache(storyId, value);
    } catch (e) {
      if (!ac.signal.aborted) setError(errorMessage(e));
    } finally {
      if (abortRef.current === ac) setBusy(false);
    }
  };

  const discard = () => {
    setResult(null);
    writeCache(storyId, null);
  };

  const paragraphs = result ? result.text.split(/\n{2,}/).filter((p) => p.trim()) : [];

  return (
    <section className="border border-story-rule bg-story-panel p-5 md:p-6" aria-labelledby="story-ai-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 id="story-ai-title" className="flex items-center gap-2 font-serif text-2xl font-semibold">
          <HgIcon name="oral-history" size={22} className="text-story-accent" />
          {t('title')}
        </h2>
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className={cn(archivalTextLink, 'flex items-center gap-1.5 text-sm')}
        >
          <HgIcon name="settings" size={14} />
          {config ? t('usingModel', { model: config.model }) : t('setUpKey')}
        </button>
      </div>

      <p className="mt-3 max-w-2xl text-sm text-story-ink-soft">{t('intro', { count: facts.length })}</p>

      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <input
          type="text"
          value={instruction}
          onChange={(e) => setInstruction(e.target.value.slice(0, STORY_INSTRUCTION_MAX))}
          placeholder={t('instructionPlaceholder')}
          aria-label={t('instructionLabel')}
          disabled={!config || busy}
          className="w-full border border-story-rule bg-background px-3 py-1.5 text-sm placeholder:text-story-ink-soft hover:border-primary disabled:opacity-50"
        />
        <Button type="button" size="sm" className={cn(archivalPrimaryButton, 'shrink-0')} onClick={generate} disabled={busy}>
          {busy ? t('writing') : !config ? t('setUpAndRetell') : result ? t('retellAgain') : t('retell')}
        </Button>
        {busy && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={cn(archivalSecondaryButton, 'shrink-0')}
            onClick={() => {
              abortRef.current?.abort();
              setBusy(false);
            }}
          >
            {t('stop')}
          </Button>
        )}
      </div>

      {error && (
        <p role="alert" className="mt-3 flex items-start gap-2 text-sm text-destructive">
          <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-destructive" />
          {error}
        </p>
      )}

      {result && (
        <div className="mt-6 border-t border-story-rule pt-5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Chip>{t('chip')}</Chip>
            <span className="text-xs text-story-ink-soft">
              {t('byline', { model: result.model, date: result.createdAt.slice(0, 10) })}
            </span>
          </div>
          <div lang={result.locale} className="mt-3 max-w-3xl space-y-4 text-lg leading-relaxed">
            {paragraphs.map((p, i) => (
              <p key={i}>
                {splitCitations(p).map((part, j) => (
                  <span key={j}>
                    {part.text}
                    {part.cites.length > 0 && (
                      <sup className="ml-0.5 font-mono text-[11px]">
                        {part.cites.map((c, k) => (
                          <span key={c}>
                            {k > 0 ? ',' : ''}
                            {factText.has(c) ? (
                              // A real link, not a tooltip: touch and keyboard
                              // readers reach the fact too.
                              <a
                                href={`#story-fact-${c}`}
                                title={factText.get(c)}
                                onClick={() => {
                                  if (factsRef.current) factsRef.current.open = true;
                                }}
                                className="text-story-accent underline-offset-2 hover:underline focus-visible:underline"
                              >
                                {c}
                              </a>
                            ) : (
                              <span title={t('unknownFact')} className="text-story-ink-soft line-through">
                                {c}
                              </span>
                            )}
                          </span>
                        ))}
                      </sup>
                    )}
                  </span>
                ))}
              </p>
            ))}
          </div>
          <p className="mt-4 max-w-3xl text-xs text-story-ink-soft">{t('disclaimer')}</p>
          <details ref={factsRef} className="mt-3 text-sm">
            <summary className="cursor-pointer font-semibold">{t('factsUsed', { count: facts.length })}</summary>
            <ol className="mt-2 space-y-1 text-xs">
              {facts.map((f) => (
                <li key={f.id} id={`story-fact-${f.id}`} className="flex scroll-mt-(--site-header-h) gap-2 target:bg-muted">
                  <span className="w-8 shrink-0 font-mono text-story-accent">{f.id}</span>
                  <span>{f.text}</span>
                </li>
              ))}
            </ol>
          </details>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={archivalSecondaryButton}
              onClick={() => void navigator.clipboard?.writeText(result.text)}
            >
              {t('copy')}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={discard}>
              {t('discard')}
            </Button>
          </div>
        </div>
      )}

      <ByokSettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </section>
  );
}
