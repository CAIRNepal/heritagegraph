'use client';

import { useRef, useEffect, useState, useCallback } from 'react';
import { useSession } from 'next-auth/react';
import { useTranslations } from 'next-intl';
import { X, Send, RotateCcw } from 'lucide-react';
import { useChatStore } from '@/lib/chat/useChatStore';
import { useChatContext } from '@/providers/ChatContextProvider';
import {
  AssistantError,
  CHAT_MAX_USER_CHARS,
  getAssistantStatus,
  postAssistantChat,
  verifyAssistantCaptcha,
  type AssistantErrorCode,
} from '@/lib/chat/assistantClient';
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

export function ChatPanel() {
  const t = useTranslations('chat');
  const { data: session } = useSession();
  const accessToken = (session as { accessToken?: string } | null)?.accessToken;
  const { surface, entityType } = useChatContext();
  const { messages, isLoading, close, addMessage, setLoading, clearMessages } =
    useChatStore();

  const [input, setInput] = useState('');
  const [offMessage, setOffMessage] = useState<string | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  // Set when the server asks for a check; holds the message to resend after it.
  const [challenge, setChallenge] = useState<{ text: string } | null>(null);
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

  const submit = useCallback(
    async (text: string) => {
      setLoading(true);
      try {
        const res = await postAssistantChat({ message: text, accessToken });
        setRemaining(res.remaining);
        addMessage({
          role: 'assistant',
          content: res.content || t('noResponse'),
          actions: res.actions,
        });
      } catch (e) {
        if (e instanceof AssistantError) {
          if (e.code === 'captcha_required') {
            setChallengeError(null);
            setChallenge({ text });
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
    [accessToken, addMessage, setLoading, t]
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
      void submit(trimmed);
    },
    [isLoading, offMessage, challenge, addMessage, submit, t]
  );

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
      void submit(pending.text);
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
  };

  const showChips = messages.length === 0 && !offMessage;
  const inputDisabled = !!offMessage || !!challenge;

  return (
    <div className="w-[320px] max-h-[480px] flex flex-col bg-card border border-border overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-4 h-12 border-b border-border shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-6 h-6 rounded-full bg-primary flex items-center justify-center text-[10px]">
            🕯️
          </div>
          <div>
            <p className="text-[12px] font-semibold text-foreground leading-tight">
              {t('title')}
            </p>
            <p className="text-[10px] text-muted-foreground leading-tight">
              {t('subtitle')}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          {messages.length > 0 && (
            <button
              onClick={startOver}
              aria-label={t('newConversation')}
              title={t('newConversation')}
              className="w-6 h-6 flex items-center justify-center rounded hover:bg-muted transition-colors"
            >
              <RotateCcw size={13} className="text-muted-foreground" />
            </button>
          )}
          <button
            onClick={close}
            aria-label={t('close')}
            className="w-6 h-6 flex items-center justify-center rounded hover:bg-muted transition-colors"
          >
            <X size={14} className="text-muted-foreground" />
          </button>
        </div>
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {messages.length === 0 && (
          <div className="text-center py-6 space-y-3">
            <div className="text-2xl">🕯️</div>
            <p className="text-[12px] text-muted-foreground max-w-[240px] mx-auto leading-relaxed">
              {t('empty')}
            </p>
          </div>
        )}

        {messages.map((msg) => (
          <ChatMessage key={msg.id} message={msg} />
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
          </div>
        )}
      </div>

      {remaining !== null && remaining <= 5 && (
        <p className="px-3 pb-1 text-[10px] text-muted-foreground">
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
          className="w-8 h-8 flex items-center justify-center rounded-full bg-primary text-primary-foreground disabled:opacity-30 hover:bg-primary/90 transition-colors shrink-0"
        >
          <Send size={14} />
        </button>
      </div>
    </div>
  );
}
