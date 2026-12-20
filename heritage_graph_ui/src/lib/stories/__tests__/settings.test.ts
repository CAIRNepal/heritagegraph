import { beforeEach, describe, expect, it } from 'vitest';

import { addSpend, DEFAULTS, forgetKey, getKey, loadSettings, overCeiling, resetSpend, saveSettings, setKey } from '../settings';

class MemoryStorage {
  private m = new Map<string, string>();
  getItem = (k: string) => this.m.get(k) ?? null;
  setItem = (k: string, v: string) => void this.m.set(k, v);
  removeItem = (k: string) => void this.m.delete(k);
  clear = () => this.m.clear();
  toJSON = () => Object.fromEntries(this.m);
}

const store = new MemoryStorage();
(globalThis as unknown as { window: unknown }).window = { localStorage: store };

describe('narrator settings', () => {
  beforeEach(() => {
    window.localStorage.clear();
    forgetKey();
    resetSpend();
  });

  it('keeps the key in memory only unless asked to remember', () => {
    setKey('sk-abc', false);
    expect(getKey()).toBe('sk-abc');
    expect(JSON.stringify(window.localStorage)).not.toContain('sk-abc');
  });

  it('remembers on this device only when opted in, and forget removes it everywhere', () => {
    setKey('sk-abc', true);
    expect(window.localStorage.getItem('hg:stories:key')).toBe('sk-abc');
    forgetKey();
    expect(getKey()).toBe('');
    expect(window.localStorage.getItem('hg:stories:key')).toBeNull();
  });

  it('never writes the key into the saved settings', () => {
    setKey('sk-abc', false);
    saveSettings({ ...DEFAULTS, remember: false });
    expect(window.localStorage.getItem('hg:stories:settings')).not.toContain('sk-abc');
  });

  it('clamps a tampered pace', () => {
    window.localStorage.setItem('hg:stories:settings', JSON.stringify({ rate: 50 }));
    expect(loadSettings().rate).toBe(1.5);
  });

  it('pauses when the next chapter would pass the ceiling', () => {
    const s = { ...DEFAULTS, ceilingUsd: 0.05 };
    expect(overCeiling(s)).toBe(false);
    addSpend(0.0496);
    expect(overCeiling(s)).toBe(true);
  });
});
