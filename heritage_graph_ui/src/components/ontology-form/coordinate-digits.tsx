"use client";

import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

export type CoordinateAxis = "lat" | "lng";

/** Degree digits per axis (latitude to 90, longitude to 180) and fixed decimals. */
const DEGREE_BOXES: Record<CoordinateAxis, number> = { lat: 2, lng: 3 };
const DECIMAL_BOXES = 6;
const MAX_DEGREES: Record<CoordinateAxis, number> = { lat: 90, lng: 180 };

interface Digits {
  negative: boolean;
  degrees: string[];
  decimals: string[];
}

/** "27.7746" -> boxes. Accepts a comma as the decimal mark and a leading minus. */
export function parseCoordinate(value: string, axis: CoordinateAxis): Digits {
  const raw = value.trim().replace(",", ".");
  const negative = raw.startsWith("-");
  const [intPart = "", fracPart = ""] = raw.replace(/^[-+]/, "").split(".");
  let int = intPart.replace(/\D/g, "");
  const degreeBoxes = DEGREE_BOXES[axis];
  if (int.length > degreeBoxes) int = int.replace(/^0+(?=\d)/, "").slice(-degreeBoxes);
  // Right-align the degrees so 77 shows as 0 7 7, not 7 7 and an empty box.
  if (int) int = int.padStart(degreeBoxes, "0");
  const frac = fracPart.replace(/\D/g, "").slice(0, DECIMAL_BOXES);
  return {
    negative,
    degrees: Array.from({ length: degreeBoxes }, (_, i) => int[i] ?? ""),
    decimals: Array.from({ length: DECIMAL_BOXES }, (_, i) => frac[i] ?? ""),
  };
}

/** Boxes -> "27.7746" (empty string when nothing is typed). */
export function composeCoordinate(d: Digits): string {
  // Drop the zeros used to right-align the degree boxes ("077" -> "77").
  const deg = d.degrees.join("").replace(/^0+(?=\d)/, "");
  const dec = d.decimals.join("");
  if (!deg && !dec) return "";
  return `${d.negative ? "-" : ""}${deg || "0"}${dec ? `.${dec}` : ""}`;
}

/** Split "27.7172, 85.3240" (or a space-separated pair) into its two numbers. */
export function parseCoordinatePair(text: string): [string, string] | null {
  const m = text.trim().match(/^(-?\d+(?:[.,]\d+)?)\s*[,;\s]\s*(-?\d+(?:[.,]\d+)?)$/);
  return m ? [m[1].replace(",", "."), m[2].replace(",", ".")] : null;
}

interface CoordinateDigitsProps {
  idPrefix: string;
  axis: CoordinateAxis;
  value: string;
  onChange: (next: string) => void;
  /** A full "lat, lng" pair pasted into any box. */
  onPastePair?: (lat: string, lng: string) => void;
  disabled?: boolean;
  hasError?: boolean;
}

/**
 * One coordinate typed digit by digit, like a one-time-code field: a
 * hemisphere toggle, degree boxes, a fixed point and six decimal boxes.
 * Typing moves to the next box, Backspace goes back, "." jumps to the
 * decimals, and pasting a number (or a "lat, lng" pair) fills the boxes.
 */
export function CoordinateDigits({
  idPrefix,
  axis,
  value,
  onChange,
  onPastePair,
  disabled = false,
  hasError = false,
}: CoordinateDigitsProps) {
  const t = useTranslations("contribute.coordinates");
  const [digits, setDigits] = useState<Digits>(() => parseCoordinate(value, axis));
  const boxRefs = useRef<Array<HTMLInputElement | null>>([]);
  const degreeBoxes = DEGREE_BOXES[axis];
  const total = degreeBoxes + DECIMAL_BOXES;

  // Follow changes made elsewhere (map click, GPS, paste into the other axis).
  useEffect(() => {
    setDigits((prev) => (composeCoordinate(prev) === value ? prev : parseCoordinate(value, axis)));
  }, [value, axis]);

  const commit = (next: Digits) => {
    setDigits(next);
    onChange(composeCoordinate(next));
  };

  const getBox = (d: Digits, i: number) => (i < degreeBoxes ? d.degrees[i] : d.decimals[i - degreeBoxes]);
  const setBox = (d: Digits, i: number, ch: string): Digits => {
    if (i < degreeBoxes) {
      const degrees = [...d.degrees];
      degrees[i] = ch;
      return { ...d, degrees };
    }
    const decimals = [...d.decimals];
    decimals[i - degreeBoxes] = ch;
    return { ...d, decimals };
  };
  const focusBox = (i: number) => {
    const el = boxRefs.current[Math.max(0, Math.min(total - 1, i))];
    el?.focus();
    el?.select();
  };

  const onBoxKeyDown = (i: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (/^\d$/.test(e.key)) {
      e.preventDefault();
      commit(setBox(digits, i, e.key));
      if (i < total - 1) focusBox(i + 1);
      return;
    }
    switch (e.key) {
      case "Backspace":
        e.preventDefault();
        if (getBox(digits, i)) {
          commit(setBox(digits, i, ""));
        } else if (i > 0) {
          commit(setBox(digits, i - 1, ""));
          focusBox(i - 1);
        }
        return;
      case "Delete":
        e.preventDefault();
        commit(setBox(digits, i, ""));
        return;
      case ".":
      case ",":
        e.preventDefault();
        focusBox(degreeBoxes);
        return;
      case "-":
        e.preventDefault();
        commit({ ...digits, negative: !digits.negative });
        return;
      case "ArrowLeft":
        e.preventDefault();
        focusBox(i - 1);
        return;
      case "ArrowRight":
        e.preventDefault();
        focusBox(i + 1);
        return;
      default:
        // Block other single characters; let Tab, Enter and shortcuts through.
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) e.preventDefault();
    }
  };

  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text");
    const pair = parseCoordinatePair(text);
    if (pair && onPastePair) {
      e.preventDefault();
      onPastePair(pair[0], pair[1]);
      return;
    }
    if (/^\s*-?\d+(?:[.,]\d+)?\s*$/.test(text)) {
      e.preventDefault();
      commit(parseCoordinate(text, axis));
    }
  };

  const degreesNum = Number(digits.degrees.join("") || 0);
  const outOfRange = degreesNum > MAX_DEGREES[axis];
  const hemisphere = axis === "lat" ? (digits.negative ? t("south") : t("north")) : digits.negative ? t("west") : t("east");
  const axisLabel = axis === "lat" ? t("latitude") : t("longitude");
  const groupId = `${idPrefix}-${axis}`;

  const box = (i: number) => (
    <input
      key={i}
      ref={(el) => {
        boxRefs.current[i] = el;
      }}
      id={i === 0 ? groupId : undefined}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      maxLength={1}
      value={getBox(digits, i)}
      onChange={(e) => {
        // Desktop keys are handled in onKeyDown; this covers virtual keyboards
        // that report every key as "Unidentified".
        const typed = e.target.value.replace(/\D/g, "");
        if (!typed) {
          commit(setBox(digits, i, ""));
          return;
        }
        commit(setBox(digits, i, typed.slice(-1)));
        if (i < total - 1) focusBox(i + 1);
      }}
      onKeyDown={(e) => onBoxKeyDown(i, e)}
      onPaste={onPaste}
      onFocus={(e) => e.currentTarget.select()}
      disabled={disabled}
      aria-label={t("digit", { axis: axisLabel, number: i + 1 })}
      className={cn(
        "h-10 w-8 border bg-background text-center font-mono text-base outline-none transition-colors",
        "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
        "disabled:cursor-not-allowed disabled:opacity-50",
        hasError || outOfRange ? "border-destructive/60" : "border-border"
      )}
    />
  );

  return (
    <div className="space-y-1">
      <label htmlFor={groupId} className="text-xs font-medium text-muted-foreground">
        {axisLabel}
      </label>
      <div role="group" aria-label={axisLabel} className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={() => commit({ ...digits, negative: !digits.negative })}
          disabled={disabled}
          aria-label={t("toggleHemisphere", { axis: axisLabel, current: hemisphere })}
          className={cn(
            "mr-1 h-10 min-w-10 border border-border bg-muted px-2 font-mono text-sm font-semibold text-foreground",
            "outline-none hover:bg-accent focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
            "disabled:cursor-not-allowed disabled:opacity-50"
          )}
        >
          {hemisphere}
        </button>
        {Array.from({ length: degreeBoxes }, (_, i) => box(i))}
        <span aria-hidden className="px-0.5 font-mono text-lg text-muted-foreground">
          .
        </span>
        {Array.from({ length: DECIMAL_BOXES }, (_, i) => box(degreeBoxes + i))}
        <span aria-hidden className="pl-0.5 font-mono text-lg text-muted-foreground">
          °
        </span>
      </div>
      {outOfRange ? (
        <p className="text-xs text-destructive" role="alert">
          {axis === "lat" ? t("outOfRangeLat") : t("outOfRangeLng")}
        </p>
      ) : null}
    </div>
  );
}
