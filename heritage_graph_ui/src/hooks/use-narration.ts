'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { NarrationQueue, type PlayState, type SpeechEngine } from '@/lib/stories/narration-queue';
import { rankVoices } from '@/lib/stories/speech';

/**
 * Sentence-by-sentence narration for story mode (spec 010 D11).
 *
 * One utterance per sentence: Chrome cuts long utterances off after about 15
 * seconds, and a sentence per utterance gives exact highlighting and clean
 * pause and resume points. Where speech is unavailable the same queue runs on
 * a reading-time timer, so the transcript still advances as captions.
 * The queue itself is in `lib/stories/narration-queue.ts`.
 */

export type { PlayState };

export interface SentenceNarrationOptions {
  rate: number;
  voiceURI: string;
  /** Called when the last sentence of the loaded list has been read. */
  onFinish: () => void;
}

const WORDS_PER_SECOND = 2.6;

export function useSentenceNarration({ rate, voiceURI, onFinish }: SentenceNarrationOptions) {
  const [state, setState] = useState<PlayState>('idle');
  const [index, setIndex] = useState(0);
  const [supported, setSupported] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const live = useRef({ rate, voiceURI, onFinish });
  live.current = { rate, voiceURI, onFinish };

  useEffect(() => {
    const ok = typeof window !== 'undefined' && 'speechSynthesis' in window;
    setSupported(ok);
    if (!ok) return;
    const load = () => setVoices(rankVoices(window.speechSynthesis.getVoices()));
    load();
    window.speechSynthesis.addEventListener?.('voiceschanged', load);
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', load);
  }, []);

  const queue = useMemo(() => {
    const engine: SpeechEngine = {
      cancel() {
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
      },
      speak(text, done) {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          const u = new SpeechSynthesisUtterance(text);
          u.rate = live.current.rate;
          u.lang = 'en-GB';
          const all = window.speechSynthesis.getVoices();
          const pick = all.find((x) => x.voiceURI === live.current.voiceURI) ?? rankVoices(all)[0];
          if (pick) {
            u.voice = pick;
            u.lang = pick.lang;
          }
          u.onend = done;
          // Our own cancel() is not a failure.
          u.onerror = (e) => {
            if (e.error !== 'canceled' && e.error !== 'interrupted') done();
          };
          window.speechSynthesis.speak(u);
        } else {
          const words = text.split(/\s+/).length;
          timer.current = setTimeout(done, (words / WORDS_PER_SECOND / live.current.rate) * 1000 + 400);
        }
      },
    };
    return new NarrationQueue(engine, {
      onState: (s, i) => {
        setState(s);
        setIndex(i);
      },
      onFinish: () => live.current.onFinish(),
    });
  }, []);

  useEffect(() => () => queue.stop(), [queue]);

  const load = useCallback((s: string[], startAt = 0, autoplay = false) => queue.load(s, startAt, autoplay), [queue]);
  const play = useCallback(() => queue.play(), [queue]);
  const pause = useCallback(() => queue.pause(), [queue]);
  const toggle = useCallback(() => queue.toggle(), [queue]);
  const next = useCallback(() => queue.next(), [queue]);
  const prev = useCallback(() => queue.prev(), [queue]);
  const jump = useCallback((i: number) => queue.jump(i), [queue]);
  const stop = useCallback(() => queue.stop(), [queue]);

  return { state, index, supported, voices, load, play, pause, toggle, next, prev, jump, stop };
}
