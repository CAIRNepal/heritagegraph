"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type ReviewShortcut = "next" | "previous" | "open" | "select" | "search" | "help";

const KEYS: Record<string, ReviewShortcut> = {
  j: "next",
  k: "previous",
  x: "select",
  "/": "search",
  "?": "help",
};
/** Keys the page or a control already uses; ours only inside the list. */
const LIST_KEYS: Record<string, ReviewShortcut> = {
  ArrowDown: "next",
  ArrowUp: "previous",
  Enter: "open",
};

const TYPING = 'input:not([type="checkbox"]), textarea, select, [contenteditable=""], [contenteditable="true"], [role="combobox"], [role="listbox"], [role="menu"]';
const OVERLAY = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="listbox"][data-state="open"], [role="menu"][data-state="open"]';

/** The command a key press stands for, or null when it belongs to something else. */
export function shortcutFor(event: KeyboardEvent, list: HTMLElement | null): ReviewShortcut | null {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return null;
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest(TYPING) || document.querySelector(OVERLAY)) return null;

  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (KEYS[key]) return KEYS[key];

  const command = LIST_KEYS[key];
  if (!command) return null;
  const onPage = !target || target === document.body;
  // Enter on a checkbox or button keeps its own meaning.
  if (command === "open") return onPage || target?.closest("[data-review-row-link]") ? "open" : null;
  return target && list?.contains(target) ? command : null;
}

const STORAGE_KEY = "hg:review-shortcuts";

/** Single-key commands, which a reviewer can switch off (WCAG 2.1.4). */
export function useReviewShortcuts(
  list: React.RefObject<HTMLElement | null>,
  run: (command: ReviewShortcut) => void,
) {
  const [enabled, setEnabled] = useState(true);
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });

  useEffect(() => {
    try {
      setEnabled(window.localStorage.getItem(STORAGE_KEY) !== "off");
    } catch {
      // Storage can be blocked; the shortcuts then stay on.
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      const command = shortcutFor(event, list.current);
      if (!command) return;
      event.preventDefault();
      latest.current(command);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [enabled, list]);

  const change = useCallback((on: boolean) => {
    setEnabled(on);
    try {
      window.localStorage.setItem(STORAGE_KEY, on ? "on" : "off");
    } catch {
      // Not remembered, but it applies to this visit.
    }
  }, []);

  return { enabled, setEnabled: change };
}
