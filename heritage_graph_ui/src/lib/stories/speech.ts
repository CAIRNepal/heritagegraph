/** Text helpers for speech. The server does the same for `spoken_text`. */

const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const TEENS = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];

function pair(n: number): string {
  if (n < 10) return ['oh', 'oh one', 'oh two', 'oh three', 'oh four', 'oh five', 'oh six', 'oh seven', 'oh eight', 'oh nine'][n];
  if (n < 20) return TEENS[n - 10];
  return TENS[Math.floor(n / 10)] + (n % 10 ? ` ${ONES[n % 10]}` : '');
}

/** "1702" is read "seventeen oh two", "1900" "nineteen hundred", "2005" "two thousand oh five". */
export function spokenYears(text: string): string {
  return text.replace(/\b(1[0-9]|20)(\d{2})\b/g, (_m, hi: string, lo: string) => {
    const h = Number(hi);
    const l = Number(lo);
    if (h === 20) return `two thousand${l ? ` ${pair(l)}` : ''}`;
    const head = h < 20 ? TEENS[h - 10] : String(h);
    return l === 0 ? `${head} hundred` : `${head} ${pair(l)}`;
  });
}

/** Voices ranked for narration: English first, British before others, local before remote. */
export function rankVoices<T extends { lang: string; name: string; localService?: boolean }>(voices: T[]): T[] {
  const score = (v: T) =>
    (v.lang.toLowerCase().startsWith('en') ? 0 : 100) +
    (v.lang.toLowerCase().startsWith('en-gb') ? 0 : v.lang.toLowerCase().startsWith('en-in') ? 1 : 2) +
    (v.localService ? 0 : 1);
  return [...voices].sort((a, b) => score(a) - score(b));
}
