"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight, BookOpen, ChevronDown, ChevronLeft, ChevronRight, Crosshair, MessageCircle, RotateCcw, Send, X,
} from "lucide-react";
import { HgIcon } from "@/components/hg-icon";
import {
  AssistantError,
  CHAT_MAX_USER_CHARS,
  askAssistant,
  askOwnModel,
  fetchStories,
  getAssistantStatus,
  resetAssistantSession,
  verifyAssistantCaptcha,
  type AssistantAction,
  type AssistantSource,
  type StoryPosition,
  type StorySummary,
} from "@/lib/assistant-client";
import { followUpFor } from "@/lib/chat/assistant-reply";
import { ByokError } from "@/lib/chat/byok-client";
import { activeByokConfig, useByok } from "@/lib/chat/byok-store";
import { APP_URL } from "@/lib/config";
import { clearHighlight, highlightAnchor } from "@/lib/chat-highlight";
import { byokMessage, ModelSettings } from "./ModelSettings";
import { TurnstileChallenge } from "./TurnstileChallenge";

interface Entry {
  role: "user" | "assistant";
  content: string;
  sources?: AssistantSource[];
  /** Suggestions the visitor chooses from; nothing happens on its own. */
  actions?: AssistantAction[];
  /** Set when the panel opened a page because the visitor asked to go there. */
  navigatedTo?: string;
}

/** The story the visitor is walking through. */
interface ActiveStory {
  summary: StorySummary;
  step: number;
}

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
const ACTION_CLASS = `mt-1 flex w-fit items-center gap-1.5 border border-border bg-background px-2 py-1 text-xs text-foreground hover:bg-surface-container ${FOCUS}`;
const ICON_BUTTON = `flex h-7 w-7 items-center justify-center hover:bg-surface-container ${FOCUS}`;

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

// The same opening words and suggestions as the curator app's assistant.
const EMPTY = "Ask about Nepali cultural heritage, ask me to open a page, or ask for a story.";
const CHIPS = ["What is HeritageGraph?", "Show me monuments", "How do I contribute?"];
/** The open panel and its conversation survive a reload of this tab. */
const SAVED = "hg_chat_state";

export function ChatWidget() {
  const router = useRouter();
  const byokState = useByok();
  const byok = activeByokConfig(byokState);
  const [view, setView] = useState<"chat" | "settings">("chat");
  const [remaining, setRemaining] = useState<number | null>(null);
  const [pendingStory, setPendingStory] = useState<string | null>(null);
  const restored = useRef(false);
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
    try {
      const saved = JSON.parse(sessionStorage.getItem(SAVED) ?? "null") as { open?: boolean; entries?: Entry[] } | null;
      if (saved?.entries) setEntries(saved.entries);
      if (saved?.open) setOpen(true);
    } catch {
      /* nothing to restore */
    }
    restored.current = true;
  }, []);

  useEffect(() => {
    if (!restored.current) return;
    try {
      sessionStorage.setItem(SAVED, JSON.stringify({ open, entries: entries.slice(-30) }));
    } catch {
      /* storage unavailable */
    }
  }, [open, entries]);

  useEffect(() => {
    listRef.current?.scrollTo?.({ top: listRef.current.scrollHeight });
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

  async function send(history: Entry[], story?: StoryPosition, typed = false) {
    storyRef.current = story;
    setError(null);
    setLoading(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      // The server keeps the conversation; only the new message is sent.
      const message = history[history.length - 1].content;
      const options = { signal: controller.signal, story };
      const reply = byok
        ? await askOwnModel(
            message,
            byok,
            history.slice(0, -1).map((e) => ({ role: e.role, content: e.content })),
            options,
          )
        : await askAssistant(message, options);
      const { story: told, remaining: left, ...entry } = reply;
      setRemaining(left ?? null);
      // Move the visitor only when they asked to be moved. The push is a client
      // navigation, so this panel stays open while the page changes behind it.
      const next = typed ? followUpFor(message, reply.actions) : null;
      if (told) {
        setActiveStory((cur) => (cur && cur.summary.id === told.id ? { ...cur, step: told.step } : cur));
      }
      setEntries([
        ...history,
        { role: "assistant", ...entry, navigatedTo: next?.kind === "navigate" ? next.action.label : undefined },
      ]);
      if (next?.kind === "navigate") router.push(next.action.path);
      else if (next?.kind === "story") setPendingStory(next.action.story_id);
    } catch (err) {
      if (controller.signal.aborted) return;
      if (err instanceof ByokError) {
        setError(byokMessage(err));
        return;
      }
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

  function submit(value = input) {
    const text = value.trim();
    if (!text || loading || offMessage || challenge) return;
    const next: Entry[] = [...entries, { role: "user", content: text }];
    setEntries(next);
    setInput("");
    void send(next, undefined, true);
  }

  function startOver() {
    abortRef.current?.abort();
    resetAssistantSession();
    setLoading(false);
    setEntries([]);
    setError(null);
    setChallenge(false);
    setRemaining(null);
    setActiveStory(null);
    clearHighlight();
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

  useEffect(() => {
    if (!pendingStory || loading) return;
    setPendingStory(null);
    startStory(pendingStory);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- startStory reads current state
  }, [pendingStory, loading]);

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

  const inputDisabled = !!offMessage || challenge;

  return (
    <>
      {open && (
        <div className="fixed bottom-[88px] right-4 z-50 sm:right-6">
          <section
            role="dialog"
            aria-label="HeritageGraph Assistant"
            onKeyDown={(e) => e.key === "Escape" && close()}
            className="flex max-h-[min(540px,calc(100dvh-7rem))] w-[min(340px,calc(100vw-2rem))] flex-col overflow-hidden border border-border bg-background text-foreground"
          >
            <header className="flex h-14 shrink-0 items-center justify-between border-b border-border px-4">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary-fill text-primary-fill-foreground">
                  <HgIcon name="oral-history" size={15} />
                </div>
                <div className="min-w-0">
                  <h2 className="text-[12px] font-semibold leading-tight">HeritageGraph Assistant</h2>
                  <button
                    type="button"
                    onClick={() => setView(view === "settings" ? "chat" : "settings")}
                    aria-expanded={view === "settings"}
                    title="Model and API key"
                    className={`mt-0.5 flex max-w-[200px] items-center gap-1 text-[11px] leading-tight text-muted-foreground hover:text-foreground ${FOCUS}`}
                  >
                    <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${byok ? "bg-primary" : "bg-success"}`} />
                    <span className="truncate font-mono">{byok ? byok.model : "HeritageGraph model"}</span>
                    <ChevronDown size={10} aria-hidden className="shrink-0" />
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setView(view === "settings" ? "chat" : "settings")}
                  aria-label="Model and API key"
                  aria-pressed={view === "settings"}
                  title="Model and API key"
                  className={`${ICON_BUTTON} ${view === "settings" || byok ? "text-primary" : "text-muted-foreground"}`}
                >
                  <HgIcon name="settings" size={14} />
                </button>
                {entries.length > 0 && (
                  <button type="button" onClick={startOver} aria-label="New conversation" title="New conversation" className={ICON_BUTTON}>
                    <RotateCcw size={13} className="text-muted-foreground" aria-hidden />
                  </button>
                )}
                <button type="button" onClick={close} aria-label="Close chat" className={ICON_BUTTON}>
                  <X size={14} className="text-muted-foreground" aria-hidden />
                </button>
              </div>
            </header>

            {view === "settings" ? (
              <ModelSettings onClose={() => setView("chat")} />
            ) : (
              <>
                <div ref={listRef} role="log" aria-live="polite" className="flex-1 space-y-2.5 overflow-y-auto p-3">
                  {entries.length === 0 && (
                    <div className="space-y-3 py-6 text-center">
                      <HgIcon name="oral-history" size={28} className="mx-auto text-primary" />
                      <p className="mx-auto max-w-[260px] text-[12px] leading-relaxed text-muted-foreground">{EMPTY}</p>
                      {!byok && (
                        <button
                          type="button"
                          onClick={() => setView("settings")}
                          className={`inline-flex items-center gap-1.5 text-[11px] underline decoration-primary underline-offset-[3px] hover:text-primary ${FOCUS}`}
                        >
                          <HgIcon name="settings" size={12} />
                          Use your own model and API key
                        </button>
                      )}
                    </div>
                  )}
                  {entries.map((m, i) => (
                    <div key={i} className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
                      <div
                        className={`max-w-[85%] whitespace-pre-wrap px-3.5 py-2.5 text-[13px] leading-relaxed ${
                          m.role === "user" ? "bg-primary-fill text-primary-fill-foreground" : "bg-surface-container"
                        }`}
                      >
                        {m.content}
                        {m.sources && m.sources.length > 0 && (
                          <ul className="mt-2 border-t border-border pt-2 text-[11px] text-muted-foreground">
                            {m.sources.map((s) => (
                              <li key={`${s.type}-${s.id}`}>{s.title}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                      {m.navigatedTo && (
                        <p role="status" className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                          <ArrowRight size={10} aria-hidden />
                          Opened {m.navigatedTo}
                        </p>
                      )}
                      {m.actions
                        ?.filter((a) => !(a.type === "navigate" && a.label === m.navigatedTo))
                        .map((a) => {
                          if (a.type === "navigate") {
                            const rec = /^\/heritage\/(Q[1-9][0-9]{0,11}|hg-[a-z]+-[0-9]{1,12})$/.exec(a.path)?.[1];
                            return (
                              <div key={`nav-${a.path}`} className="flex flex-wrap gap-x-2">
                                <button type="button" onClick={() => router.push(a.path)} className={ACTION_CLASS}>
                                  <ArrowRight size={10} aria-hidden />
                                  Open {a.label}
                                </button>
                                {rec && (
                                  <a href={`${APP_URL}/stories?tell=${encodeURIComponent(rec)}`} className={ACTION_CLASS}>
                                    <BookOpen size={10} aria-hidden />
                                    Listen to the story of {a.label}
                                  </a>
                                )}
                              </div>
                            );
                          }
                          if (a.type === "highlight") {
                            return (
                              <button key={`hl-${a.anchor_id}`} type="button" onClick={() => point(a.anchor_id)} className={ACTION_CLASS}>
                                <Crosshair size={10} aria-hidden />
                                Show on the page: {a.label}
                              </button>
                            );
                          }
                          return (
                            <button key={`story-${a.story_id}`} type="button" onClick={() => startStory(a.story_id)} className={ACTION_CLASS}>
                              <BookOpen size={10} aria-hidden />
                              Start the story: {a.title}
                            </button>
                          );
                        })}
                    </div>
                  ))}

                  {loading && (
                    <p className="w-fit bg-surface-container px-3.5 py-2.5 text-[13px] text-muted-foreground" role="status">
                      <span className="animate-pulse motion-reduce:animate-none">Thinking...</span>
                    </p>
                  )}
                  {highlightNote && (
                    <p role="status" className="border border-border p-3 text-[12px] text-muted-foreground">
                      {highlightNote}
                    </p>
                  )}
                  {challenge && (
                    <div role="group" aria-label="One quick check" className="space-y-2 border border-border p-3 text-[12px]">
                      <p className="font-semibold">One quick check</p>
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
                    <p role="status" className="border border-border p-3 text-[12px] text-muted-foreground">
                      {offMessage}
                    </p>
                  )}
                  {error && !offMessage && (
                    <div role="alert" className="border border-error p-3 text-[12px] text-error">
                      <p>{error}</p>
                      {lastIsUser && !challenge && (
                        <button type="button" onClick={() => void send(entries, storyRef.current)} className={`mt-2 underline ${FOCUS}`}>
                          Try again
                        </button>
                      )}
                    </div>
                  )}

                  {entries.length === 0 && !offMessage && (
                    <div className="pt-2">
                      <div className="flex flex-wrap gap-1.5 px-1">
                        {CHIPS.map((chip) => (
                          <button
                            key={chip}
                            type="button"
                            onClick={() => submit(chip)}
                            className={`border border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:text-primary ${FOCUS}`}
                          >
                            {chip}
                          </button>
                        ))}
                      </div>
                      {stories.length > 0 && (
                        <div className="mt-3 border-t border-border pt-2">
                          <h3 className="px-1 pb-1 text-[11px] font-semibold">Guided stories</h3>
                          <ul className="space-y-1">
                            {stories.map((s) => (
                              <li key={s.id}>
                                <button
                                  type="button"
                                  onClick={() => tellStep(s, 1)}
                                  className={`flex w-full items-start gap-2 border border-border px-2.5 py-1.5 text-left hover:bg-surface-container ${FOCUS}`}
                                >
                                  <BookOpen size={12} aria-hidden className="mt-0.5 shrink-0 text-primary" />
                                  <span>
                                    <span className="block text-[12px] font-medium">{s.title}</span>
                                    <span className="block text-[11px] leading-snug text-muted-foreground">{s.summary}</span>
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

                {remaining !== null && remaining <= 5 && (
                  <p className="px-3 pb-1 text-[11px] text-muted-foreground">{remaining} messages left in this conversation</p>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    submit();
                  }}
                  className="flex shrink-0 items-end gap-2 border-t border-border px-3 py-2.5"
                >
                  <textarea
                    ref={inputRef}
                    rows={1}
                    value={input}
                    maxLength={CHAT_MAX_USER_CHARS}
                    disabled={inputDisabled}
                    placeholder="Ask something..."
                    aria-label="Ask something..."
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        submit();
                      }
                    }}
                    className="max-h-20 flex-1 resize-none bg-transparent text-[13px] leading-relaxed outline-none placeholder:text-muted-foreground disabled:opacity-50"
                  />
                  <button
                    type="submit"
                    aria-label="Send message"
                    disabled={loading || !input.trim() || inputDisabled}
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-fill text-primary-fill-foreground hover:opacity-90 disabled:opacity-30 ${FOCUS}`}
                  >
                    <Send size={14} aria-hidden />
                  </button>
                </form>
              </>
            )}
          </section>
        </div>
      )}

      <button
        ref={launcherRef}
        type="button"
        aria-label={open ? "Close chat" : "Open chat"}
        onClick={() => (open ? close() : setOpen(true))}
        className={`fixed bottom-6 right-4 z-50 flex h-12 w-12 items-center justify-center rounded-full bg-primary-fill text-primary-fill-foreground sm:right-6 ${FOCUS}`}
      >
        <MessageCircle size={20} aria-hidden />
        <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-background bg-success" />
      </button>
    </>
  );
}
