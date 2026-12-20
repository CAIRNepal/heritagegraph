"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, BookOpen, ChevronLeft, ChevronRight, Crosshair, MessageCircle, Send, X } from "lucide-react";
import {
  AssistantError,
  CHAT_MAX_USER_CHARS,
  askAssistant,
  fetchStories,
  getAssistantStatus,
  verifyAssistantCaptcha,
  type AssistantAction,
  type AssistantSource,
  type StoryPosition,
  type StorySummary,
} from "@/lib/assistant-client";
import { APP_URL } from "@/lib/config";
import { clearHighlight, highlightAnchor } from "@/lib/chat-highlight";
import { TurnstileChallenge } from "./TurnstileChallenge";

interface Entry {
  role: "user" | "assistant";
  content: string;
  sources?: AssistantSource[];
  /** Suggestions the visitor chooses from; nothing happens on its own. */
  actions?: AssistantAction[];
}

/** The story the visitor is walking through. */
interface ActiveStory {
  summary: StorySummary;
  step: number;
}

const ACTION_CLASS =
  "mt-2 flex w-fit items-center gap-1.5 border bg-background px-2 py-1 text-xs hover:bg-surface-low focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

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
  const [stories, setStories] = useState<StorySummary[]>([]);
  const [activeStory, setActiveStory] = useState<ActiveStory | null>(null);
  const [highlightNote, setHighlightNote] = useState<string | null>(null);
  // The story position of the message in flight, so a retry or a resend after the
  // check carries it again.
  const storyRef = useRef<StoryPosition | undefined>(undefined);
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
    void fetchStories().then(setStories);
  }, [open]);

  useEffect(() => () => clearHighlight(), []);

  function close() {
    setOpen(false);
    // Launcher mounts after state flush.
    setTimeout(() => launcherRef.current?.focus(), 0);
  }

  async function send(history: Entry[], story?: StoryPosition) {
    storyRef.current = story;
    setError(null);
    setLoading(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      // The server keeps the conversation; only the new message is sent.
      const reply = await askAssistant(history[history.length - 1].content, {
        signal: controller.signal,
        story,
      });
      const { story: told, ...entry } = reply;
      if (told) {
        setActiveStory((cur) => (cur && cur.summary.id === told.id ? { ...cur, step: told.step } : cur));
      }
      setEntries([...history, { role: "assistant", ...entry }]);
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

  /** Tells one step of a story: the server narrates it from published records. */
  function tellStep(summary: StorySummary, step: number) {
    if (loading || offMessage || challenge) return;
    const title = summary.steps[step - 1]?.title;
    if (!title) return;
    setHighlightNote(null);
    setActiveStory({ summary, step });
    const next: Entry[] = [...entries, { role: "user", content: `Tell me about: ${title}` }];
    setEntries(next);
    void send(next, { id: summary.id, step });
  }

  function startStory(storyId: string) {
    const summary = stories.find((s) => s.id === storyId);
    if (summary) tellStep(summary, 1);
  }

  function point(anchorId: string) {
    setHighlightNote(highlightAnchor(anchorId) ? null : "That part is not on this page. Open the record first.");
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
    void send(entries, storyRef.current);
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
                  {m.actions?.map((a) => {
                    if (a.type === "navigate") {
                      const rec = /^\/heritage\/(Q[1-9][0-9]{0,11}|hg-[a-z]+-[0-9]{1,12})$/.exec(a.path)?.[1];
                      return (
                        <span key={`nav-${a.path}`} className="flex flex-wrap gap-x-2">
                          <Link href={a.path} className={ACTION_CLASS}>
                            <ArrowRight className="h-3 w-3" aria-hidden />
                            Open {a.label}
                          </Link>
                          {rec && (
                            <a href={`${APP_URL}/stories?tell=${encodeURIComponent(rec)}`} className={ACTION_CLASS}>
                              <BookOpen className="h-3 w-3" aria-hidden />
                              Listen to the story of {a.label}
                            </a>
                          )}
                        </span>
                      );
                    }
                    if (a.type === "highlight") {
                      return (
                        <button
                          key={`hl-${a.anchor_id}`}
                          type="button"
                          onClick={() => point(a.anchor_id)}
                          className={ACTION_CLASS}
                        >
                          <Crosshair className="h-3 w-3" aria-hidden />
                          Show on the page: {a.label}
                        </button>
                      );
                    }
                    return (
                      <button
                        key={`story-${a.story_id}`}
                        type="button"
                        onClick={() => startStory(a.story_id)}
                        className={ACTION_CLASS}
                      >
                        <BookOpen className="h-3 w-3" aria-hidden />
                        Start the story: {a.title}
                      </button>
                    );
                  })}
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
            {entries.length === 0 && !offMessage && stories.length > 0 && (
              <div className="space-y-2 border-t pt-3">
                <h3 className="label-caps text-muted-foreground">Guided stories</h3>
                <ul className="space-y-2">
                  {stories.map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => tellStep(s, 1)}
                        className="flex w-full items-start gap-2 border p-2 text-left hover:bg-surface-low focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      >
                        <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
                        <span>
                          <span className="block text-sm font-medium">{s.title}</span>
                          <span className="block text-xs text-muted-foreground">{s.summary}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {loading && (
              <p className="text-sm text-muted-foreground" role="status">
                Thinking...
              </p>
            )}
            {highlightNote && (
              <p role="status" className="border p-3 text-sm text-muted-foreground">
                {highlightNote}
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
                    onClick={() => void send(entries, storyRef.current)}
                    className="mt-2 underline focus-visible:outline-2 focus-visible:outline-error"
                  >
                    Try again
                  </button>
                )}
              </div>
            )}
          </div>

          {activeStory && (
            <div role="group" aria-label={activeStory.summary.title} className="border-t px-3 py-2">
              <p className="text-xs font-medium">
                Step {activeStory.step} of {activeStory.summary.steps.length}:{" "}
                {activeStory.summary.steps[activeStory.step - 1]?.title}
              </p>
              <p className="text-xs text-muted-foreground">Each step is told from published records only.</p>
              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => tellStep(activeStory.summary, activeStory.step - 1)}
                  disabled={activeStory.step <= 1 || loading || !!offMessage || challenge}
                  className="inline-flex h-9 items-center gap-1 border px-2 text-xs hover:bg-surface-low focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-40"
                >
                  <ChevronLeft className="h-3 w-3" aria-hidden />
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => tellStep(activeStory.summary, activeStory.step + 1)}
                  disabled={
                    activeStory.step >= activeStory.summary.steps.length || loading || !!offMessage || challenge
                  }
                  className="inline-flex h-9 items-center gap-1 bg-primary-fill px-2 text-xs text-primary-fill-foreground hover:bg-primary-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-40"
                >
                  Next
                  <ChevronRight className="h-3 w-3" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveStory(null);
                    clearHighlight();
                  }}
                  className="ml-auto text-xs underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-primary"
                >
                  End story
                </button>
              </div>
            </div>
          )}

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
