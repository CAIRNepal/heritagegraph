import { describe, expect, it } from 'vitest';

import { NarrationQueue, type PlayState, type SpeechEngine } from '../narration-queue';

function setup() {
  const spoken: string[] = [];
  let finish: (() => void) | null = null;
  let cancels = 0;
  const engine: SpeechEngine = {
    speak(text, done) {
      spoken.push(text);
      finish = done;
    },
    cancel() {
      cancels += 1;
    },
  };
  const states: { s: PlayState; i: number }[] = [];
  let finished = 0;
  const q = new NarrationQueue(engine, {
    onState: (s, i) => states.push({ s, i }),
    onFinish: () => (finished += 1),
  });
  return {
    q,
    spoken,
    states,
    cancels: () => cancels,
    finished: () => finished,
    /** The engine says the current utterance ended. */
    end: () => finish?.(),
    /** A cancelled utterance's late end event. */
    staleEnd: (fn: (() => void) | null) => fn?.(),
    last: () => states[states.length - 1],
    grab: () => finish,
  };
}

const S = ['One.', 'Two.', 'Three.'];

describe('narration queue', () => {
  it('speaks one sentence per utterance, in order, and finishes once', () => {
    const t = setup();
    t.q.load(S, 0, true);
    t.end();
    t.end();
    expect(t.spoken).toEqual(S);
    t.end();
    expect(t.last()).toEqual({ s: 'idle', i: 2 });
    expect(t.finished()).toBe(1);
  });

  it('keeps the highlighted index on the sentence being spoken', () => {
    const t = setup();
    t.q.load(S, 0, true);
    expect(t.last()).toEqual({ s: 'playing', i: 0 });
    t.end();
    expect(t.last()).toEqual({ s: 'playing', i: 1 });
  });

  it('pauses on the same sentence and resumes from it', () => {
    const t = setup();
    t.q.load(S, 0, true);
    t.end();
    t.q.pause();
    expect(t.last()).toEqual({ s: 'paused', i: 1 });
    t.q.play();
    expect(t.spoken).toEqual(['One.', 'Two.', 'Two.']);
    expect(t.last()).toEqual({ s: 'playing', i: 1 });
  });

  it('ignores the end event of an utterance that was cancelled', () => {
    const t = setup();
    t.q.load(S, 0, true);
    const stale = t.grab();
    t.q.pause();
    t.staleEnd(stale);
    expect(t.spoken).toEqual(['One.']);
    expect(t.last().s).toBe('paused');
  });

  it('skips forward and back, and stays inside the list', () => {
    const t = setup();
    t.q.load(S, 0, true);
    t.q.next();
    expect(t.spoken[t.spoken.length - 1]).toBe('Two.');
    t.q.prev();
    t.q.prev();
    expect(t.q.index).toBe(0);
    t.q.jump(99);
    expect(t.q.index).toBe(2);
  });

  it('moves the highlight without speaking when paused or idle', () => {
    const t = setup();
    t.q.load(S, 1, false);
    expect(t.q.index).toBe(1);
    t.q.next();
    expect(t.q.index).toBe(2);
    expect(t.spoken).toEqual([]);
    expect(t.last()).toEqual({ s: 'idle', i: 2 });
  });

  it('starts at a deep-linked sentence and clamps a bad one', () => {
    const t = setup();
    t.q.load(S, 2, true);
    expect(t.spoken).toEqual(['Three.']);
    t.q.load(S, 40);
    expect(t.q.index).toBe(2);
  });

  it('toggles between playing and paused', () => {
    const t = setup();
    t.q.load(S, 0, false);
    t.q.toggle();
    expect(t.q.status).toBe('playing');
    t.q.toggle();
    expect(t.q.status).toBe('paused');
  });
});
