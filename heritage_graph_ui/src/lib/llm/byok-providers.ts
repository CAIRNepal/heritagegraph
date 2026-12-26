/**
 * Model vendors a visitor can use with their own API key (bring your own key).
 *
 * The browser calls these hosts directly, so the key never reaches the
 * HeritageGraph server. next.config.ts reads BYOK_CONNECT_ORIGINS to allow them
 * in the Content-Security-Policy `connect-src`; a base URL on any other origin
 * is blocked by the browser unless the deployment adds it through
 * BYOK_EXTRA_CONNECT_ORIGINS. Keep this file free of `@/` imports: the Next
 * config imports it at build time.
 */

/** The request shape a vendor speaks. */
export type ByokApiStyle = 'openai' | 'anthropic';

export interface ByokProvider {
  id: string;
  name: string;
  baseUrl: string;
  apiStyle: ByokApiStyle;
  /** A model id to start from; the visitor can change it or list the vendor's models. */
  modelHint: string;
  /** Where the visitor creates a key. */
  keyUrl?: string;
  /** False for local servers that take no key. */
  needsKey: boolean;
}

export const BYOK_PROVIDERS: readonly ByokProvider[] = [
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    apiStyle: 'openai',
    modelHint: 'openai/gpt-4o-mini',
    keyUrl: 'https://openrouter.ai/keys',
    needsKey: true,
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    apiStyle: 'openai',
    modelHint: 'gpt-4o-mini',
    keyUrl: 'https://platform.openai.com/api-keys',
    needsKey: true,
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    apiStyle: 'anthropic',
    modelHint: 'claude-sonnet-5-5',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    needsKey: true,
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    apiStyle: 'openai',
    modelHint: 'gemini-2.5-flash',
    keyUrl: 'https://aistudio.google.com/apikey',
    needsKey: true,
  },
  {
    id: 'groq',
    name: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    apiStyle: 'openai',
    modelHint: 'llama-3.3-70b-versatile',
    keyUrl: 'https://console.groq.com/keys',
    needsKey: true,
  },
  {
    id: 'mistral',
    name: 'Mistral',
    baseUrl: 'https://api.mistral.ai/v1',
    apiStyle: 'openai',
    modelHint: 'mistral-small-latest',
    keyUrl: 'https://console.mistral.ai/api-keys',
    needsKey: true,
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    apiStyle: 'openai',
    modelHint: 'deepseek-chat',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    needsKey: true,
  },
  {
    id: 'together',
    name: 'Together AI',
    baseUrl: 'https://api.together.xyz/v1',
    apiStyle: 'openai',
    modelHint: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
    keyUrl: 'https://api.together.ai/settings/api-keys',
    needsKey: true,
  },
  {
    id: 'ollama',
    name: 'Ollama (this computer)',
    baseUrl: 'http://localhost:11434/v1',
    apiStyle: 'openai',
    modelHint: 'llama3.2',
    needsKey: false,
  },
  {
    id: 'custom',
    name: 'Other (OpenAI-compatible)',
    baseUrl: '',
    apiStyle: 'openai',
    modelHint: '',
    // The key is optional: some self-hosted servers take none.
    needsKey: false,
  },
];

export const DEFAULT_BYOK_PROVIDER_ID = 'openrouter';

export function byokProvider(id: string): ByokProvider {
  return BYOK_PROVIDERS.find((p) => p.id === id) ?? BYOK_PROVIDERS[BYOK_PROVIDERS.length - 1];
}

/** Origins the CSP must allow for the presets (the custom entry has none). */
export const BYOK_CONNECT_ORIGINS: readonly string[] = [
  ...new Set(
    BYOK_PROVIDERS.filter((p) => p.baseUrl).flatMap((p) => {
      const origin = new URL(p.baseUrl).origin;
      // Ollama may be reached as localhost or 127.0.0.1.
      return p.id === 'ollama' ? [origin, origin.replace('localhost', '127.0.0.1')] : [origin];
    }),
  ),
];
