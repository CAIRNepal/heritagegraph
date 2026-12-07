"use client";

import { useEffect, useRef, useState } from "react";
import { MessageCircle, Send, X } from "lucide-react";
import {
  AssistantError,
  CHAT_MAX_USER_CHARS,
  askAssistant,
  type AssistantSource,
  type ChatTurn,
} from "@/lib/assistant-client";

interface Entry extends ChatTurn {
  sources?: AssistantSource[];
}

const GREETING =
  "Namaste. Ask me about Nepal's monuments, festivals, deities, people, guthis or rituals.";

export function ChatWidget() {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
      const turns = history.map(({ role, content }) => ({ role, content }));
      const reply = await askAssistant(turns, controller.signal);
      setEntries([...history, { role: "assistant", ...reply }]);
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err instanceof AssistantError ? err.message : "Something went wrong. Please try again.");
    } finally {
      if (abortRef.current === controller) setLoading(false);
    }
  }

  function submit() {
    const text = input.trim();
    if (!text || loading) return;
    const next: Entry[] = [...entries, { role: "user", content: text }];
    setEntries(next);
    setInput("");
    void send(next);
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
            {error && (
              <div role="alert" className="border border-error p-3 text-sm text-error">
                <p>{error}</p>
                {lastIsUser && (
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
              placeholder="Ask about Nepal's heritage"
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
              disabled={loading || !input.trim()}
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
