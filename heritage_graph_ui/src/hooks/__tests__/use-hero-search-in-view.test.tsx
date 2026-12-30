// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let pathname = '/';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));

import { focusHeroSearch, useHeroSearchInView } from '../use-hero-search-in-view';

type Callback = (entries: Array<{ isIntersecting: boolean }>) => void;
let callback: Callback | null = null;
const disconnect = vi.fn();

beforeEach(() => {
  callback = null;
  disconnect.mockReset();
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(cb: Callback) {
        callback = cb;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

function addHero() {
  document.body.innerHTML = '<div data-hero-search><input aria-label="hero" /></div>';
}

describe('useHeroSearchInView', () => {
  it('is true on the home route from the first render, so there is never a flash of two searches', () => {
    pathname = '/';
    addHero();
    const { result } = renderHook(() => useHeroSearchInView());
    expect(result.current).toBe(true);
  });

  it('follows the hero as it leaves and re-enters the viewport', () => {
    pathname = '/';
    addHero();
    const { result } = renderHook(() => useHeroSearchInView());
    act(() => callback?.([{ isIntersecting: false }]));
    expect(result.current).toBe(false);
    act(() => callback?.([{ isIntersecting: true }]));
    expect(result.current).toBe(true);
  });

  it('is false on pages with no hero search, so the header search stays', () => {
    pathname = '/explore';
    const { result } = renderHook(() => useHeroSearchInView());
    expect(result.current).toBe(false);
  });

  it('falls back to showing the header search when the home page has no hero element', () => {
    pathname = '/';
    const { result } = renderHook(() => useHeroSearchInView());
    expect(result.current).toBe(false);
  });

  it('stops observing on unmount', () => {
    pathname = '/';
    addHero();
    renderHook(() => useHeroSearchInView()).unmount();
    expect(disconnect).toHaveBeenCalled();
  });
});

describe('focusHeroSearch', () => {
  it('focuses the hero input and reports it', () => {
    addHero();
    expect(focusHeroSearch()).toBe(true);
    expect(document.activeElement).toBe(document.querySelector('input'));
  });

  it('reports false when there is none', () => {
    expect(focusHeroSearch()).toBe(false);
  });
});
