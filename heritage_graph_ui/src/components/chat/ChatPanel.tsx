'use client';

import { useRef, useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useTranslations } from 'next-intl';
import { X, Send, RotateCcw, BookOpen, ChevronLeft, ChevronRight, ChevronDown } from 'lucide-react';
import { HgIcon } from '@/components/hg-icon';
import { useByokErrorMessage } from '@/components/llm/use-byok-error-message';
import { followUpFor } from '@/lib/chat/assistant-reply';
import { useChatStore } from '@/lib/chat/useChatStore';
import { ByokError } from '@/lib/llm/byok-client';
import { activeByokConfig, useByokStore } from '@/lib/llm/byok-store';
import { cn } from '@/lib/utils';
import { useChatContext } from '@/providers/ChatContextProvider';
import {
  AssistantError,
  CHAT_MAX_USER_CHARS,
  fetchStories,
  getAssistantStatus,
  postAssistantChat,
  postByokAssistantChat,
  verifyAssistantCaptcha,
  type AssistantErrorCode,
  type StoryPosition,
  type StorySummary,
} from '@/lib/chat/assistantClient';
import { AssistantModelSettings } from './AssistantModelSettings';
import { ChatMessage, TypingIndicator } from './ChatMessage';
import { SuggestionChips } from './SuggestionChips';
import { TurnstileChallenge } from './TurnstileChallenge';

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '';

const ERROR_KEYS: Record<AssistantErrorCode, string> = {
  off: 'off',
  captcha_required: 'captchaBody',
  session_limit: 'sessionLimit',
  busy: 'busy',
  invalid: 'invalid',
  network: 'network',
  unavailable: 'unavailable',
};

/** The story the visitor is walking through, and the step titles for the buttons. */
interface ActiveStory {
  summary: StorySummary;
  step: number;
}

export function ChatPanel() {
  const t = useTranslations('chat');
  const router = useRouter();
  const byokError = useByokErrorMessage();
  const byok = useByokStore((s) => activeByokConfig(s));
  const [view, setView] = useState<'chat' | 'settings'>('chat');
  const { data: session } = useSession();
  const accessToken = (session as { accessToken?: string } | null)?.accessToken;
  const { surface, entityType } = useChatContext();
  const { messages, isLoading, close, addMessage, setLoading, clearMessages } =
    useChatStore();

  const [input, setInput] = useState('');
  const [offMessage, setOffMessage] = useState<string | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  // Set when the server asks for a check; holds the message to resend after it.
  const [challenge, setChallenge] = useState<{
    text: string;
    story?: StoryPosition;
  } | null>(null);
  const [stories, setStories] = useState<StorySummary[]>([]);
  const [activeStory, setActiveStory] = useState<ActiveStory | null>(null);
  const [challengeError, setChallengeError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length, isLoading, challenge]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    getAssistantStatus(accessToken, controller.signal).then((s) => {
      if (!s.enabled) setOffMessage(s.message || t('off'));
    });
    return () => controller.abort();
  }, [accessToken, t]);

  useEffect(() => {
    const controller = new AbortController();
    fetchStories(controller.signal).then(setStories);
    return () => controller.abort();
  }, []);

  // A guided story the visitor asked for, started once the reply has landed.
  const [pendingStory, setPendingStory] = useState<string | null>(null);

  const submit = useCallback(
    async (text: string, story?: StoryPosition, followUp = false) => {
      setLoading(true);
      try {
        // This app's record pages differ from the public site's, so say which one
        // this is: the server only links to a page that exists here.
        const context = { surface: 'dashboard' as const };
        const res = byok
          ? await postByokAssistantChat({
              message: text,
              accessToken,
              story,
              context,
              config: byok,
              // The transcript so far, without the message being sent now.
              history: useChatStore
                .getState()
                .messages.slice(0, -1)
                .map((m) => ({ role: m.role, content: m.content })),
            })
          : await postAssistantChat({ message: text, accessToken, story, context });
        setRemaining(res.remaining);
        if (res.story) {
          const told = res.story;
          setActiveStory((cur) =>
            cur && cur.summary.id === told.id ? { ...cur, step: told.step } : cur
          );
        }
        // Move the visitor only when they asked to be moved.
        const next = followUp ? followUpFor(text, res.actions) : null;
        addMessage({
          role: 'assistant',
          content: res.content || t('noResponse'),
          actions: res.actions,
          navigatedTo: next?.kind === 'navigate' ? next.action.label : undefined,
        });
        if (next?.kind === 'navigate') {
          router.push(next.action.path);
        } else if (next?.kind === 'story') {
          setPendingStory(next.action.story_id);
        }
      } catch (e) {
        if (e instanceof ByokError) {
          addMessage({ role: 'assistant', content: byokError(e) });
        } else if (e instanceof AssistantError) {
          if (e.code === 'captcha_required') {
            setChallengeError(null);
            setChallenge({ text, story });
            return;
          }
          if (e.code === 'off') setOffMessage(e.detail || t('off'));
          addMessage({ role: 'assistant', content: t(ERROR_KEYS[e.code]) });
        } else {
          addMessage({ role: 'assistant', content: t('unavailable') });
        }
      } finally {
        setLoading(false);
      }
    },
    [accessToken, addMessage, setLoading, t, byok, byokError, router]
  );

  const handleSend = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || isLoading || offMessage || challenge) return;
      if (trimmed.length > CHAT_MAX_USER_CHARS) {
        addMessage({
          role: 'assistant',
          content: t('tooLong', { max: CHAT_MAX_USER_CHARS }),
        });
        return;
      }
      addMessage({ role: 'user', content: trimmed });
      setInput('');
      void submit(trimmed, undefined, true);
    },
    [isLoading, offMessage, challenge, addMessage, submit, t]
  );

  /** Tell one step of a story: the server narrates it from published records. */
  const tellStep = useCallback(
    (summary: StorySummary, step: number) => {
      if (isLoading || offMessage || challenge) return;
      const title = summary.steps[step - 1]?.title;
      if (!title) return;
      const text = t('storyAsk', { title });
      setActiveStory({ summary, step });
      addMessage({ role: 'user', content: text });
      void submit(text, { id: summary.id, step });
    },
    [isLoading, offMessage, challenge, addMessage, submit, t]
  );

  const startStory = useCallback(
    (storyId: string) => {
      const summary = stories.find((s) => s.id === storyId);
      if (summary) tellStep(summary, 1);
    },
    [stories, tellStep]
  );

  useEffect(() => {
    if (!pendingStory || isLoading) return;
    setPendingStory(null);
    startStory(pendingStory);
  }, [pendingStory, isLoading, startStory]);

  const handleToken = useCallback(
    async (token: string) => {
      const pending = challenge;
      if (!pending) return;
      let ok = false;
      try {
        ok = await verifyAssistantCaptcha(token, accessToken);
      } catch {
        ok = false;
      }
      if (!ok) {
        setChallengeError(t('captchaFailed'));
        return;
      }
      setChallenge(null);
      void submit(pending.text, pending.story);
    },
    [challenge, accessToken, submit, t]
  );

  const handleChallengeError = useCallback(
    () => setChallengeError(t('captchaUnavailable')),
    [t]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend(input);
    }
  };

  const startOver = () => {
    clearMessages();
    setChallenge(null);
    setChallengeError(null);
    setRemaining(null);
    setActiveStory(null);
  };

  const showChips = messages.length === 0 && !offMessage;
  const inputDisabled = !!offMessage || !!challenge;

  return (
    <div className="w-[min(340px,calc(100vw-2rem))] max-h-[min(540px,calc(100dvh-7rem))] flex flex-col bg-card border border-border overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-4 h-14 border-b border-border shrink-0">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="w-7 h-7 shrink-0 rounded-full bg-primary-fill text-primary-fill-foreground flex items-center justify-center">
            <HgIcon name="oral-history" size={15} />
          </div>
          <div className="min-w-0">
            <p className="text-[12px] font-semibold text-foreground leading-tight">
              {t('title')}
            </p>
            {/* The model selector: says which model answers, and opens the settings. */}
            <button
              type="button"
              onClick={() => setView(view === 'settings' ? 'chat' : 'settings')}
              aria-expanded={view === 'settings'}
              title={t('modelSettings')}
              className="mt-0.5 flex max-w-[200px] items-center gap-1 text-[11px] leading-tight text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <span
                aria-hidden
                className={cn('size-1.5 shrink-0 rounded-full', byok ? 'bg-primary' : 'bg-success')}
              />
              <span className="truncate font-mono">
                {byok ? byok.model : t('siteModel')}
              </span>
              <ChevronDown size={10} aria-hidden className="shrink-0" />
            </button>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setView(view === 'settings' ? 'chat' : 'settings')}
            aria-label={t('modelSettings')}
            aria-pressed={view === 'settings'}
            title={t('modelSettings')}
            className={cn(
              'w-7 h-7 flex items-center justify-center hover:bg-muted transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
              view === 'settings' || byok ? 'text-primary' : 'text-muted-foreground'
            )}
          >
            <HgIcon name="settings" size={14} />
          </button>
          {messages.length > 0 && (
            <button
              onClick={startOver}
              aria-label={t('newConversation')}
              title={t('newConversation')}
              className="w-7 h-7 flex items-center justify-center hover:bg-muted transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <RotateCcw size={13} className="text-muted-foreground" />
            </button>
          )}
          <button
            onClick={close}
            aria-label={t('close')}
            className="w-7 h-7 flex items-center justify-center hover:bg-muted transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <X size={14} className="text-muted-foreground" />
          </button>
        </div>
      </div>

      {view === 'settings' ? (
        <AssistantModelSettings onClose={() => setView('chat')} />
      ) : (
      <>
      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {messages.length === 0 && (
          <div className="text-center py-6 space-y-3">
            <HgIcon name="oral-history" size={28} className="mx-auto text-primary" />
            <p className="text-[12px] text-muted-foreground max-w-[260px] mx-auto leading-relaxed">
              {t('empty')}
            </p>
            {!byok && (
              <button
                type="button"
                onClick={() => setView('settings')}
                className="inline-flex items-center gap-1.5 text-[11px] text-foreground underline decoration-primary underline-offset-[3px] hover:text-primary"
              >
                <HgIcon name="settings" size={12} />
                {t('useOwnKey')}
              </button>
            )}
          </div>
        )}

        {messages.map((msg) => (
          <ChatMessage key={msg.id} message={msg} onStartStory={startStory} />
        ))}

        {isLoading && <TypingIndicator />}

        {challenge && (
          <div role="group" aria-label={t('captchaTitle')} className="border border-border p-3 space-y-2">
            <p className="text-[12px] font-semibold text-foreground">
              {t('captchaTitle')}
            </p>
            <p className="text-[12px] text-muted-foreground">{t('captchaBody')}</p>
            {TURNSTILE_SITE_KEY ? (
              <TurnstileChallenge
                siteKey={TURNSTILE_SITE_KEY}
                onToken={handleToken}
                onError={handleChallengeError}
              />
            ) : (
              <p role="alert" className="text-[12px] text-destructive">
                {t('captchaUnavailable')}
              </p>
            )}
            {challengeError && (
              <p role="alert" className="text-[12px] text-destructive">
                {challengeError}
              </p>
            )}
          </div>
        )}

        {offMessage && (
          <p role="status" className="border border-border p-3 text-[12px] text-muted-foreground">
            {offMessage}
          </p>
        )}

        {showChips && (
          <div className="pt-2">
            <SuggestionChips
              entityType={entityType}
              surface={surface}
              onSelect={handleSend}
            />
            {stories.length > 0 && (
              <div className="mt-3 border-t border-border pt-2">
                <p className="px-1 pb-1 text-[11px] font-semibold text-foreground">
                  {t('storiesHeading')}
                </p>
                <ul className="space-y-1">
                  {stories.map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => tellStep(s, 1)}
                        className="flex w-full items-start gap-2 border border-border px-2.5 py-1.5 text-left transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      >
                        <BookOpen size={12} aria-hidden className="mt-0.5 shrink-0 text-primary" />
                        <span>
                          <span className="block text-[12px] font-medium text-foreground">
                            {s.title}
                          </span>
                          <span className="block text-[11px] leading-snug text-muted-foreground">
                            {s.summary}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>

      {activeStory && (
        <div
          role="group"
          aria-label={activeStory.summary.title}
          className="shrink-0 border-t border-border px-3 py-2"
        >
          <p className="text-[11px] font-semibold text-foreground">
            {t('storyStep', {
              step: activeStory.step,
              of: activeStory.summary.steps.length,
              title: activeStory.summary.steps[activeStory.step - 1]?.title ?? '',
            })}
          </p>
          <p className="text-[11px] text-muted-foreground">{t('storyNote')}</p>
          <div className="mt-1.5 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => tellStep(activeStory.summary, activeStory.step - 1)}
              disabled={activeStory.step <= 1 || isLoading || inputDisabled}
              className="flex items-center gap-1 border border-border px-2 py-1 text-[11px] text-foreground transition-colors hover:bg-muted disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <ChevronLeft size={11} aria-hidden />
              {t('storyBack')}
            </button>
            <button
              type="button"
              onClick={() => tellStep(activeStory.summary, activeStory.step + 1)}
              disabled={
                activeStory.step >= activeStory.summary.steps.length ||
                isLoading ||
                inputDisabled
              }
              className="flex items-center gap-1 border border-border bg-primary-fill px-2 py-1 text-[11px] text-primary-fill-foreground transition-colors hover:opacity-90 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {t('storyNext')}
              <ChevronRight size={11} aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => setActiveStory(null)}
              className="ml-auto text-[11px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
              {t('storyEnd')}
            </button>
          </div>
        </div>
      )}

      {remaining !== null && remaining <= 5 && (
        <p className="px-3 pb-1 text-[11px] text-muted-foreground">
          {t('remaining', { count: remaining })}
        </p>
      )}

      {/* Input */}
      <div className="flex items-end gap-2 px-3 py-2.5 border-t border-border shrink-0">
        <textarea
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={t('placeholder')}
          aria-label={t('placeholder')}
          rows={1}
          maxLength={CHAT_MAX_USER_CHARS}
          disabled={inputDisabled}
          className="flex-1 resize-none bg-transparent text-[13px] text-foreground placeholder:text-muted-foreground outline-none max-h-20 leading-relaxed disabled:opacity-50"
        />
        <button
          onClick={() => handleSend(input)}
          aria-label={t('send')}
          disabled={!input.trim() || isLoading || inputDisabled}
          className="w-8 h-8 flex items-center justify-center rounded-full bg-primary-fill text-primary-fill-foreground disabled:opacity-30 hover:opacity-90 transition-opacity shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <Send size={14} />
        </button>
      </div>
      </>
      )}
    </div>
  );
}
