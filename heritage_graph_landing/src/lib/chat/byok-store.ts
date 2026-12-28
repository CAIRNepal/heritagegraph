/**
 * The visitor's own model settings, kept only in this browser: localStorage when
 * they ask to be remembered, otherwise sessionStorage. Never sent to HeritageGraph.
 * Same storage key and shape as the curator app (heritage_graph_ui lib/llm/byok-store).
 */
import { useSyncExternalStore } from "react";
import { byokProvider, DEFAULT_BYOK_PROVIDER_ID, type ByokApiStyle } from "./byok-providers";

export interface ByokConfig {
  providerId: string;
  baseUrl: string;
  apiStyle: ByokApiStyle;
  apiKey: string;
  model: string;
  remember: boolean;
}

export interface ByokState {
  config: ByokConfig | null;
  enabled: boolean;
}

const KEY = "hg_byok";
const EMPTY: ByokState = { config: null, enabled: false };
let state: ByokState | null = null;
const listeners = new Set<() => void>();

function read(storage: Storage): ByokState | null {
  try {
    const parsed = JSON.parse(storage.getItem(KEY) ?? "null") as Partial<ByokState> | null;
    const c = parsed?.config;
    if (!c || typeof c.baseUrl !== "string" || typeof c.model !== "string") return null;
    return {
      enabled: parsed?.enabled !== false,
      config: {
        providerId: c.providerId || DEFAULT_BYOK_PROVIDER_ID,
        baseUrl: c.baseUrl,
        apiStyle: c.apiStyle === "anthropic" ? "anthropic" : "openai",
        apiKey: typeof c.apiKey === "string" ? c.apiKey : "",
        model: c.model,
        remember: Boolean(c.remember),
      },
    };
  } catch {
    return null;
  }
}

function snapshot(): ByokState {
  if (state) return state;
  if (typeof window === "undefined") return EMPTY;
  try {
    state = read(window.sessionStorage) ?? read(window.localStorage) ?? EMPTY;
  } catch {
    state = EMPTY;
  }
  return state;
}

function set(next: ByokState): void {
  state = next;
  try {
    window.localStorage.removeItem(KEY);
    window.sessionStorage.removeItem(KEY);
    if (next.config) {
      const target = next.config.remember ? window.localStorage : window.sessionStorage;
      target.setItem(KEY, JSON.stringify(next));
    }
  } catch {
    /* storage unavailable: settings last for this page only */
  }
  listeners.forEach((listener) => listener());
}

export const saveByok = (config: ByokConfig) => set({ config, enabled: true });
export const clearByok = () => set(EMPTY);
export const setByokEnabled = (enabled: boolean) => {
  const { config } = snapshot();
  if (config) set({ config, enabled });
};

export function useByok(): ByokState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot,
    () => EMPTY,
  );
}

/** The settings to use for a request, or null when the site's own model applies. */
export function activeByokConfig({ config, enabled }: ByokState): ByokConfig | null {
  if (!enabled || !config || !config.baseUrl || !config.model) return null;
  if (byokProvider(config.providerId).needsKey && !config.apiKey) return null;
  return config;
}
