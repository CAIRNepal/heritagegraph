/**
 * The visitor's narrator choices (spec 010 D12).
 *
 * The key lives in memory for the tab. "Remember on this device" is opt-in and
 * writes it to localStorage; `forgetKey` removes it from both. Nothing here is
 * ever sent anywhere except in the `X-HG-Narrator-Key` header of a story call.
 */

export type NarratorMode = 'house' | 'template' | 'own' | 'local';

export interface NarratorSettings {
  mode: NarratorMode;
  provider: string;
  model: string;
  /** Spending ceiling for own-model tellings, USD. */
  ceilingUsd: number;
  length: 'short' | 'standard' | 'long';
  lens: string;
  rate: number;
  voiceURI: string;
  remember: boolean;
  /** OpenAI-compatible base URL for a model on the visitor's own device. */
  localUrl: string;
  localModel: string;
}

export const DEFAULTS: NarratorSettings = {
  mode: 'house',
  provider: 'openai',
  model: '',
  ceilingUsd: 0.05,
  length: 'standard',
  lens: 'default',
  rate: 1,
  voiceURI: '',
  remember: false,
  localUrl: 'http://localhost:11434/v1',
  localModel: '',
};

const SETTINGS_KEY = 'hg:stories:settings';
const KEY_KEY = 'hg:stories:key';

let memoryKey = '';
let spentUsd = 0;

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function loadSettings(): NarratorSettings {
  const raw = storage()?.getItem(SETTINGS_KEY);
  if (!raw) return { ...DEFAULTS };
  try {
    const s = { ...DEFAULTS, ...(JSON.parse(raw) as Partial<NarratorSettings>) };
    s.rate = Math.min(1.5, Math.max(0.8, Number(s.rate) || 1));
    s.ceilingUsd = Math.max(0, Number(s.ceilingUsd) || DEFAULTS.ceilingUsd);
    return s;
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s: NarratorSettings): void {
  storage()?.setItem(SETTINGS_KEY, JSON.stringify(s));
}

export function getKey(): string {
  if (memoryKey) return memoryKey;
  const kept = storage()?.getItem(KEY_KEY) ?? '';
  if (kept) memoryKey = kept;
  return memoryKey;
}

export function setKey(key: string, remember: boolean): void {
  memoryKey = key.trim();
  const st = storage();
  if (!st) return;
  if (remember && memoryKey) st.setItem(KEY_KEY, memoryKey);
  else st.removeItem(KEY_KEY);
}

export function forgetKey(): void {
  memoryKey = '';
  storage()?.removeItem(KEY_KEY);
}

export function hasKey(): boolean {
  return getKey().length > 0;
}

export const spent = () => spentUsd;
export const addSpend = (usd: number) => {
  if (usd > 0) spentUsd += usd;
};
export const resetSpend = () => {
  spentUsd = 0;
};
/** True when the visitor's ceiling would be passed by another chapter of about `next` dollars. */
export const overCeiling = (s: NarratorSettings, next = 0.0005) => spentUsd + next > s.ceilingUsd;

/** The ceiling and running total as the API wants them. */
export const spendNow = (s: NarratorSettings) => ({ ceiling_usd: s.ceilingUsd, spent_usd: spentUsd });
