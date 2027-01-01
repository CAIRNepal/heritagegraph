/**
 * Turns a Bikram Sambat date or a plainly worded rough date into the EDTF form
 * the backend accepts (`cidoc_data/edtf_field.py`). Anything not understood
 * returns null: the contributor is asked to reword it, never guessed at.
 */
import { BS_MONTHS_EN, adToBS, bsToAD } from "@/lib/bikram-sambat";

/** Years whose months and days the converter knows. Other years convert as a year only. */
export const BS_CONVERT_RANGE = { first: 2000, last: 2090 } as const;

const pad = (n: number, size = 2) => String(n).padStart(size, "0");
const iso = (d: Date) => `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** A BS year starts in mid April, so it spans two AD years. */
export function bsYearSpan(year: number): [number, number] {
  return [year - 57, year - 56];
}

export interface BsConversion {
  /** The AD equivalent, as EDTF. */
  edtf: string;
  /** The date as the contributor entered it, romanised. */
  written: string;
  precision: "day" | "month" | "year";
  /** True when a month or day was given for a year the converter cannot place. */
  monthIgnored: boolean;
}

/** `month` is 1 to 12 or 0 for "not known"; `day` is 0 for "not known". */
export function convertBsDate(year: number, month = 0, day = 0): BsConversion | null {
  if (!Number.isInteger(year) || year < 158 || year > 2200) return null;
  if (month < 0 || month > 12 || day < 0 || day > 32 || (day && !month)) return null;

  const written = [day || null, month ? BS_MONTHS_EN[month - 1] : null, year, "BS"]
    .filter(Boolean)
    .join(" ");
  const inRange = year >= BS_CONVERT_RANGE.first && year <= BS_CONVERT_RANGE.last;

  if (month && inRange) {
    try {
      if (day) {
        const ad = bsToAD({ year, month, day });
        const back = adToBS(ad);
        // A day the month does not have rolls into the next one: refuse it.
        if (back.month !== month || back.day !== day) return null;
        return { edtf: iso(ad), written, precision: "day", monthIgnored: false };
      }
      const start = bsToAD({ year, month, day: 1 });
      const end = bsToAD({ year, month, day: 27 });
      for (let d = 28; d <= 32; d += 1) {
        const next = bsToAD({ year, month, day: d });
        if (adToBS(next).month !== month) break;
        end.setTime(next.getTime());
      }
      return { edtf: `${iso(start)}/${iso(end)}`, written, precision: "month", monthIgnored: false };
    } catch {
      return null;
    }
  }

  const [a, b] = bsYearSpan(year);
  return {
    edtf: `${pad(a, 4)}/${pad(b, 4)}`,
    written,
    precision: "year",
    monthIgnored: Boolean(month),
  };
}

export type RoughKind = "exact" | "around" | "uncertain" | "before" | "after" | "between" | "decade" | "century";

export interface RoughDate {
  edtf: string;
  kind: RoughKind;
  /** The years (or decade, or century number) to name in the confirmation. */
  a: string;
  b?: string;
  fromBs: boolean;
}

const ERA = /\s*\b(b\.?\s?s\.?|a\.?\s?d\.?|c\.?\s?e\.?)(?=\s|$|\?)/g;

/** A year as EDTF digits, or null when it is not a plausible year. */
function year(text: string, bs: boolean, now: number): number | null {
  if (!/^\d{3,4}$/.test(text)) return null;
  const n = Number(text);
  const latest = bs ? now + 57 : now;
  return n >= (bs ? 158 : 100) && n <= latest ? n : null;
}

export function parseRoughDate(input: string, now = new Date().getFullYear()): RoughDate | null {
  let text = input.trim().toLowerCase().replace(/[.,]$/, "").replace(/\s+/g, " ");
  if (!text) return null;

  const eras = [...text.matchAll(ERA)].map((m) => (m[1].startsWith("b") ? "bs" : "ad"));
  if (new Set(eras).size > 1) return null;
  const bs = eras[0] === "bs";
  text = text.replace(ERA, "").trim();

  const y4 = (n: number) => pad(n, 4);
  const lo = (n: number) => y4(bs ? bsYearSpan(n)[0] : n);
  const hi = (n: number) => y4(bs ? bsYearSpan(n)[1] : n);
  const qualified = (n: number, q: "~" | "?") => (bs ? `${lo(n)}${q}/${hi(n)}${q}` : `${y4(n)}${q}`);
  const make = (kind: RoughKind, edtf: string, a: number | string, b?: number): RoughDate => ({
    kind,
    edtf,
    a: String(a),
    b: b === undefined ? undefined : String(b),
    fromBs: bs,
  });
  const one = (pattern: RegExp): number | null => {
    const m = pattern.exec(text);
    return m ? year(m[1], bs, now) : null;
  };

  let n = one(/^(\d+)$/);
  if (n !== null) return make("exact", bs ? `${lo(n)}/${hi(n)}` : y4(n), n);

  n = one(/^(?:around|about|circa|c\.|ca\.|approximately|approx\.?|roughly) ?(\d+)$/);
  if (n !== null) return make("around", qualified(n, "~"), n);

  n = one(/^(?:maybe|probably|possibly|perhaps) (\d+)$/) ?? one(/^(\d+) ?\?$/);
  if (n !== null) return make("uncertain", qualified(n, "?"), n);

  n = one(/^(?:before|prior to|earlier than) (\d+)$/);
  if (n !== null) return make("before", `../${hi(n)}`, n);

  n = one(/^(?:after|later than) (\d+)$/);
  if (n !== null) return make("after", `${lo(n)}/..`, n);

  const range = /^(?:between |from )?(\d+) ?(?:and|to|-) ?(\d+)$/.exec(text);
  if (range) {
    const a = year(range[1], bs, now);
    const b = year(range[2], bs, now);
    return a !== null && b !== null && a < b ? make("between", `${lo(a)}/${hi(b)}`, a, b) : null;
  }

  // Decades and centuries are read in the AD calendar only.
  if (bs) return null;

  const decade = /^(?:the )?(\d{2,3}[1-9]0)'?s$/.exec(text);
  if (decade) {
    // "1800s" could be the decade or the century, so years ending 00 are not read.
    const d = Number(decade[1]);
    return d % 100 !== 0 && d >= 100 && d <= now ? make("decade", `${y4(d).slice(0, 3)}X`, d) : null;
  }

  const century = /^(?:the )?(\d{1,2})(?:st|nd|rd|th) century$/.exec(text);
  if (century) {
    const c = Number(century[1]);
    if (c < 2 || c > Math.ceil(now / 100)) return null;
    return make("century", `${pad(c - 1)}XX`, century[1]);
  }
  return null;
}
