import { create } from 'zustand';

import { byokProvider, DEFAULT_BYOK_PROVIDER_ID, type ByokApiStyle } from './byok-providers';

/**
 * The visitor's own model settings. They live only in this browser: in
 * localStorage when the visitor asks to be remembered on this device,
 * otherwise in sessionStorage, which the browser clears when the tab closes.
 * Nothing here is ever sent to the HeritageGraph API.
 */
export interface ByokConfig {
  providerId: string;
  baseUrl: string;
  apiStyle: ByokApiStyle;
  apiKey: string;
  model: string;
  remember: boolean;
}

interface ByokStore {
  /** Null until the visitor saves settings. */
  config: ByokConfig | null;
  /** Whether chat and stories use the visitor's key rather than the site's. */
  enabled: boolean;
  save: (config: ByokConfig) => void;
  setEnabled: (v: boolean) => void;
  clear: () => void;
}

export const BYOK_STORAGE_KEY = 'hg_byok';

interface Stored {
  config: ByokConfig;
  enabled: boolean;
}

function readStorage(storage: Storage): Stored | null {
  try {
    const raw = storage.getItem(BYOK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Stored>;
    const c = parsed.config;
    if (!c || typeof c.baseUrl !== 'string' || typeof c.model !== 'string') return null;
    return {
      enabled: parsed.enabled !== false,
      config: {
        providerId: c.providerId || DEFAULT_BYOK_PROVIDER_ID,
        baseUrl: c.baseUrl,
        apiStyle: c.apiStyle === 'anthropic' ? 'anthropic' : 'openai',
        apiKey: typeof c.apiKey === 'string' ? c.apiKey : '',
        model: c.model,
        remember: Boolean(c.remember),
      },
    };
  } catch {
    return null;
  }
}

function load(): Stored | null {
  if (typeof window === 'undefined') return null;
  try {
    return readStorage(window.sessionStorage) ?? readStorage(window.localStorage);
  } catch {
    return null;
  }
}

function persist(stored: Stored | null) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(BYOK_STORAGE_KEY);
    window.sessionStorage.removeItem(BYOK_STORAGE_KEY);
    if (!stored) return;
    const target = stored.config.remember ? window.localStorage : window.sessionStorage;
    target.setItem(BYOK_STORAGE_KEY, JSON.stringify(stored));
  } catch {
    /* storage unavailable (private mode): settings last for this page only */
  }
}

const initial = load();

export const useByokStore = create<ByokStore>((set, get) => ({
  config: initial?.config ?? null,
  enabled: initial?.enabled ?? false,

  save: (config) => {
    persist({ config, enabled: true });
    set({ config, enabled: true });
  },

  setEnabled: (enabled) => {
    const { config } = get();
    if (!config) return;
    persist({ config, enabled });
    set({ enabled });
  },

  clear: () => {
    persist(null);
    set({ config: null, enabled: false });
  },
}));

/** The settings to use for a request, or null when the site's own model applies. */
export function activeByokConfig(state: Pick<ByokStore, 'config' | 'enabled'>): ByokConfig | null {
  const { config, enabled } = state;
  if (!enabled || !config || !config.baseUrl || !config.model) return null;
  if (byokProvider(config.providerId).needsKey && !config.apiKey) return null;
  return config;
}
