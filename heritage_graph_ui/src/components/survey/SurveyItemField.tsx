"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { keyOf, optionsOf, val } from "@/lib/survey/survey-engine";
import type { Answers, SurveyItem, Translate } from "@/lib/survey/types";

interface SurveyItemFieldProps {
  item: SurveyItem;
  answers: Answers;
  t: Translate;
  missing?: boolean;
  /** `picked` is true when the change came from clicking an option (used for auto-advance). */
  onChange: (id: string, value: unknown, picked?: boolean) => void;
}

/** Static HTML from the questionnaire schema (trusted content, translated as one string). */
export function SurveyNote({ item, t }: { item: SurveyItem; t: Translate }) {
  return (
    <div
      className="space-y-2 text-base leading-relaxed text-muted-foreground [&_b]:font-semibold [&_b]:text-foreground"
      dangerouslySetInnerHTML={{ __html: item.html ? t(item.html) : t(String(item.label ?? "")) }}
    />
  );
}

function ItemLabel({ item, answers, t, id }: { item: SurveyItem; answers: Answers; t: Translate; id: string }) {
  const label = val(item.label, answers, t) ?? "";
  const hint = val(item.hint, answers, t);
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block font-serif text-xl leading-snug font-semibold text-foreground md:text-2xl">
        {t(label)}
        {item.req === "hard" ? (
          <span className="ml-1 text-destructive" aria-hidden="true">
            *
          </span>
        ) : null}
      </label>
      {hint ? <p className="text-sm leading-relaxed text-muted-foreground">{t(hint)}</p> : null}
    </div>
  );
}

function Choices({ item, answers, t, onChange, multi }: SurveyItemFieldProps & { multi: boolean }) {
  const id = keyOf(item);
  const os = optionsOf(item, answers);
  const cur = answers[id];
  const selected = (v: string) => (multi ? ((cur as string[] | undefined) ?? []).includes(v) : String(cur ?? "") === v);
  const full = multi && item.max != null && ((cur as string[] | undefined) ?? []).length >= item.max;

  const toggle = (v: string) => {
    if (!multi) return onChange(id, v, true);
    const excl = (item.exclusive ?? []).map(String);
    let next = new Set((cur as string[] | undefined) ?? []);
    if (next.has(v)) next.delete(v);
    else if (excl.includes(v)) next = new Set([v]);
    else {
      excl.forEach((x) => next.delete(x));
      next.add(v);
    }
    onChange(id, os.map((o) => o.v).filter((x) => next.has(x)), true);
  };

  return (
    <div className="space-y-2">
      <div role={multi ? "group" : "radiogroup"} className="flex flex-col gap-2" data-survey-choices>
        {os.map((o, i) => {
          const on = selected(o.v);
          const disabled = full && !on;
          return (
            <label
              key={o.v}
              className={cn(
                "group flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors md:text-base",
                "focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background",
                on
                  ? "border-primary bg-primary/10 text-foreground"
                  : "border-border bg-card hover:border-primary/40 hover:bg-muted/40",
                disabled && "cursor-not-allowed opacity-50",
              )}
            >
              <input
                type={multi ? "checkbox" : "radio"}
                name={id}
                value={o.v}
                checked={on}
                disabled={disabled}
                onChange={() => toggle(o.v)}
                className="sr-only"
              />
              <kbd
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded border font-mono text-xs",
                  on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-muted-foreground",
                )}
              >
                {String.fromCharCode(65 + i)}
              </kbd>
              <span className="min-w-0 flex-1">{t(o.l)}</span>
              <Check className={cn("size-4 shrink-0 text-primary", on ? "opacity-100" : "opacity-0")} aria-hidden="true" />
            </label>
          );
        })}
      </div>
      {multi ? (
        <p className="text-xs text-muted-foreground">
          {item.max ? t("Choose up to {n}", { n: item.max }) : t("Choose as many as you like")}
        </p>
      ) : null}
    </div>
  );
}

/** Searchable list: only a name picked from the list counts as an answer. */
function Combo({ item, answers, t, onChange }: SurveyItemFieldProps) {
  const id = keyOf(item);
  const all = useMemo(() => (item.list ?? []).map(([v, g]) => ({ v, g: g ?? "" })), [item.list]);
  const [text, setText] = useState(() => (answers[id] ? t(String(answers[id])) : ""));
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  const matches = useMemo(() => {
    const s = text.trim().toLowerCase();
    if (!s) return all;
    const names = (o: { v: string }) => [o.v, t(o.v)].map((x) => x.toLowerCase());
    const starts = all.filter((o) => names(o).some((x) => x.startsWith(s)));
    const rest = all.filter(
      (o) => !starts.includes(o) && [...names(o), o.g.toLowerCase(), t(o.g).toLowerCase()].some((x) => x.includes(s)),
    );
    return starts.concat(rest);
  }, [all, text, t]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const pick = (o: { v: string }) => {
    setText(t(o.v));
    setOpen(false);
    onChange(id, o.v);
  };

  return (
    <div ref={boxRef} className="relative">
      <Input
        id={`survey-${id}`}
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        aria-controls={`survey-${id}-list`}
        autoComplete="off"
        spellCheck={false}
        value={text}
        placeholder={t(item.ph || "Start typing to search…")}
        className="h-11 text-base"
        onChange={(e) => {
          const v = e.target.value;
          setText(v);
          const m = all.find((o) => [o.v, t(o.v)].some((x) => x.toLowerCase() === v.trim().toLowerCase()));
          onChange(id, m ? m.v : "");
          setActive(0);
          setOpen(v.trim().length > 0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (!open) return setOpen(true);
            setActive((a) => Math.max(0, Math.min(matches.length - 1, a + (e.key === "ArrowDown" ? 1 : -1))));
          } else if (e.key === "Enter" && open && matches.length) {
            // handled here, so the survey does not also move to the next question
            e.preventDefault();
            pick(matches[Math.max(active, 0)]);
          } else if (e.key === "Escape") setOpen(false);
        }}
      />
      {open ? (
        <ul
          ref={listRef}
          id={`survey-${id}-list`}
          role="listbox"
          className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md"
        >
          {matches.length ? (
            matches.map((o, i) => (
              <li
                key={o.v}
                role="option"
                aria-selected={i === active}
                data-index={i}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(o);
                }}
                onMouseEnter={() => setActive(i)}
                className={cn("cursor-pointer rounded-md px-3 py-2 text-sm", i === active && "bg-muted")}
              >
                <span className="block font-medium text-foreground">{t(o.v)}</span>
                {o.g ? <small className="block text-xs text-muted-foreground">{t(o.g)}</small> : null}
              </li>
            ))
          ) : (
            <li className="px-3 py-2 text-sm text-muted-foreground">{t("Nothing matches “{q}”", { q: text })}</li>
          )}
        </ul>
      ) : null}
    </div>
  );
}

/** One question: its label, hint and input. */
export function SurveyItemField(props: SurveyItemFieldProps) {
  const { item, answers, t, onChange, missing } = props;
  const id = keyOf(item);
  const inputId = `survey-${id}`;
  const raw = answers[id];
  const value = raw == null ? "" : String(raw);
  const ring = missing ? "border-destructive ring-2 ring-destructive/30" : "";

  let control: React.ReactNode = null;
  switch (item.type) {
    case "note":
      return <SurveyNote item={item} t={t} />;
    case "single":
      control = <Choices {...props} multi={false} />;
      break;
    case "multi":
      control = <Choices {...props} multi />;
      break;
    case "combo":
      control = <Combo {...props} />;
      break;
    case "long":
      control = (
        <Textarea
          id={inputId}
          value={value}
          rows={4}
          placeholder={item.ph ? t(item.ph) : undefined}
          onChange={(e) => onChange(id, e.target.value)}
          className={cn("min-h-28 text-base", ring)}
        />
      );
      break;
    case "number":
      control = (
        <Input
          id={inputId}
          type="number"
          inputMode="decimal"
          step="any"
          min={item.min}
          max={item.max}
          value={value}
          placeholder={item.ph ? t(item.ph) : undefined}
          onChange={(e) => onChange(id, e.target.value)}
          className={cn("h-11 max-w-60 text-base", ring)}
        />
      );
      break;
    case "tel":
      control = (
        <Input
          id={inputId}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={value}
          placeholder={item.ph}
          onChange={(e) => onChange(id, e.target.value)}
          className={cn("h-11 text-base", ring)}
        />
      );
      break;
    case "email":
      control = (
        <Input
          id={inputId}
          type="email"
          inputMode="email"
          autoComplete="email"
          value={value}
          placeholder={item.ph}
          onChange={(e) => onChange(id, e.target.value)}
          className={cn("h-11 text-base", ring)}
        />
      );
      break;
    default:
      control = (
        <Input
          id={inputId}
          type="text"
          value={value}
          placeholder={item.ph ? t(item.ph) : undefined}
          onChange={(e) => onChange(id, e.target.value)}
          className={cn("h-11 text-base", ring)}
        />
      );
  }

  return (
    <div className={cn("space-y-4 rounded-xl transition-colors", missing && "bg-destructive/5 p-3 -m-3")}>
      <ItemLabel item={item} answers={answers} t={t} id={inputId} />
      {control}
    </div>
  );
}
