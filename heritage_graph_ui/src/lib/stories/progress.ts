/** "Continue listening": where the visitor stopped, kept on this device only. */

const KEY = 'hg:stories:progress';
const MAX = 6;

export interface Progress {
  slug: string;
  title: string;
  chapter: number;
  sentence: number;
  of: number;
  at?: number;
}

function store(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function loadProgress(): Progress[] {
  try {
    const raw = JSON.parse(store()?.getItem(KEY) ?? '[]') as Progress[];
    return Array.isArray(raw) ? raw.filter((p) => typeof p?.slug === 'string' && typeof p.title === 'string').slice(0, MAX) : [];
  } catch {
    return [];
  }
}

export function rememberProgress(p: Progress): void {
  const rest = loadProgress().filter((x) => x.slug !== p.slug);
  store()?.setItem(KEY, JSON.stringify([{ ...p, at: Date.now() }, ...rest].slice(0, MAX)));
}

export function forgetProgress(slug: string): void {
  store()?.setItem(KEY, JSON.stringify(loadProgress().filter((x) => x.slug !== slug)));
}
