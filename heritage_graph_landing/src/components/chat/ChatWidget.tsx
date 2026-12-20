"use client";

import { useEffect, useRef, useState } from "react";
import { MessageCircle, Send, X } from "lucide-react";
import {
  AssistantError,
  CHAT_MAX_USER_CHARS,
  askAssistant,
  getAssistantStatus,
  verifyAssistantCaptcha,
  type AssistantSource,
} from "@/lib/assistant-client";
import { TurnstileChallenge } from "./TurnstileChallenge";

interface Entry {
  role: "user" | "assistant";
  content: string;
  sources?: AssistantSource[];
}

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

const GREETING =
  "Namaste. Ask me about heritage monuments, festivals, deities, people, guthis or rituals.";

export function ChatWidget() {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offMessage, setOffMessage] = useState<string | null>(null);
  const [challenge, setChallenge] = useState(false);
  const [challengeError, setChallengeError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [entries, loading, error, open]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    if (!open) return;
    void getAssistantStatus().then((s) => {
      if (!s.enabled) setOffMessage(s.message || "The assistant is switched off for now.");
    });
  }, [open]);

  function close() {
    setOpen(false);
    // Launcher mounts after state flush.
    setTimeout(() => launcherRef.current?.focus(), 0);
  }

  async function send(history: Entry[]) {
    setError(null);
    setLoading(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      // The server keeps the conversation; only the new message is sent.
      const reply = await askAssistant(history[history.length - 1].content, controller.signal);
      setEntries([...history, { role: "assistant", ...reply }]);
    } catch (err) {
      if (controller.signal.aborted) return;
      if (err instanceof AssistantError && err.captcha) {
        setChallengeError(null);
        setChallenge(true);
        return;
      }
      if (err instanceof AssistantError && err.off) setOffMessage(err.message);
      setError(err instanceof AssistantError ? err.message : "Something went wrong. Please try again.");
    } finally {
      if (abortRef.current === controller) setLoading(false);
    }
  }

  function submit() {
    const text = input.trim();
    if (!text || loading || offMessage || challenge) return;
    const next: Entry[] = [...entries, { role: "user", content: text }];
    setEntries(next);
    setInput("");
    void send(next);
  }

  async function onToken(token: string) {
    let ok = false;
    try {
      ok = await verifyAssistantCaptcha(token);
    } catch {
      ok = false;
    }
    if (!ok) {
      setChallengeError("The check did not pass. Please try again.");
      return;
    }
    setChallenge(false);
    void send(entries);
  }

  const lastIsUser = entries.length > 0 && entries[entries.length - 1].role === "user";

  return (
    <>
      {!open && (
        <button
          ref={launcherRef}
          type="button"
          aria-label="Open HeritageGraph assistant"
          onClick={() => setOpen(true)}
          className="fixed bottom-4 right-4 z-50 inline-flex h-12 items-center gap-2 bg-primary-fill px-4 text-primary-fill-foreground shadow-lg hover:bg-primary-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <MessageCircle className="h-5 w-5" aria-hidden />
          <span className="label-caps">Ask</span>
        </button>
      )}
      {open && (
        <section
          role="dialog"
          aria-label="HeritageGraph assistant"
          onKeyDown={(e) => e.key === "Escape" && close()}
          className="fixed inset-x-0 bottom-0 z-50 flex h-[min(34rem,100dvh)] flex-col border bg-background text-foreground shadow-xl sm:inset-x-auto sm:bottom-4 sm:right-4 sm:max-h-[calc(100dvh-2rem)] sm:w-96"
        >
          <header className="flex items-center justify-between bg-primary-fill px-4 py-3 text-primary-fill-foreground">
            <h2 className="font-serif text-lg">HeritageGraph Assistant</h2>
            <button
              type="button"
              aria-label="Close assistant"
              onClick={close}
              className="inline-flex h-11 w-11 items-center justify-center hover:bg-primary-container focus-visible:outline-2 focus-visible:outline-primary-foreground"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </header>

          <div ref={listRef} role="log" aria-live="polite" className="flex-1 space-y-3 overflow-y-auto p-4">
            <p className="bg-surface-container p-3 text-sm text-muted-foreground">{GREETING}</p>
            {entries.map((m, i) => (
              <div key={i} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
                <div
                  className={
                    m.role === "user"
                      ? "max-w-[85%] whitespace-pre-wrap bg-primary-fill p-3 text-sm text-primary-fill-foreground"
                      : "max-w-[85%] whitespace-pre-wrap border bg-surface-low p-3 text-sm"
                  }
                >
                  {m.content}
                  {m.sources && m.sources.length > 0 && (
                    <ul className="mt-2 border-t pt-2 text-xs text-muted-foreground">
                      {m.sources.map((s) => (
                        <li key={`${s.type}-${s.id}`}>{s.title}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            ))}
            {loading && (
              <p className="text-sm text-muted-foreground" role="status">
                Thinking...
              </p>
            )}
            {challenge && (
              <div role="group" aria-label="One quick check" className="space-y-2 border p-3 text-sm">
                <p className="font-medium">One quick check</p>
                <p className="text-muted-foreground">
                  Please complete this check to continue; your message will be sent afterwards.
                </p>
                {TURNSTILE_SITE_KEY ? (
                  <TurnstileChallenge
                    siteKey={TURNSTILE_SITE_KEY}
                    onToken={(t) => void onToken(t)}
                    onError={() => setChallengeError("The check could not be loaded. Please try again later.")}
                  />
                ) : (
                  <p role="alert" className="text-error">
                    The check could not be loaded. Please try again later.
                  </p>
                )}
                {challengeError && (
                  <p role="alert" className="text-error">
                    {challengeError}
                  </p>
                )}
              </div>
            )}
            {offMessage && (
              <p role="status" className="border p-3 text-sm text-muted-foreground">
                {offMessage}
              </p>
            )}
            {error && !offMessage && (
              <div role="alert" className="border border-error p-3 text-sm text-error">
                <p>{error}</p>
                {lastIsUser && !challenge && (
                  <button
                    type="button"
                    onClick={() => void send(entries)}
                    className="mt-2 underline focus-visible:outline-2 focus-visible:outline-error"
                  >
                    Try again
                  </button>
                )}
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
            className="flex items-end gap-2 border-t p-3"
          >
            <label htmlFor="hg-chat-input" className="sr-only">
              Your message
            </label>
            <textarea
              id="hg-chat-input"
              ref={inputRef}
              rows={2}
              value={input}
              maxLength={CHAT_MAX_USER_CHARS}
              disabled={!!offMessage || challenge}
              placeholder="Ask about cultural heritage"
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  submit();
                }
              }}
              className="min-h-10 flex-1 resize-none border border-outline bg-background p-2 text-sm placeholder:text-outline focus-visible:outline-2 focus-visible:outline-primary"
            />
            <button
              type="submit"
              aria-label="Send message"
              disabled={loading || !input.trim() || !!offMessage || challenge}
              className="inline-flex h-10 w-10 items-center justify-center bg-primary-fill text-primary-fill-foreground hover:bg-primary-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
            >
              <Send className="h-4 w-4" aria-hidden />
            </button>
          </form>
        </section>
      )}
    </>
  );
}
