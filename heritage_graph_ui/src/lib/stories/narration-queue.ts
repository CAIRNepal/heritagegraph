/**
 * The narration queue (spec 010 D11), free of React and of the browser.
 *
 * One utterance per sentence. The engine is injected: the hook gives it
 * `speechSynthesis`, tests give it a recorder. Every call to `speak` bumps a
 * token so a late `onend` from a cancelled utterance can never advance the queue.
 */

export type PlayState = 'idle' | 'playing' | 'paused';

export interface SpeechEngine {
  /** Say one sentence, then call `done` (also on an error that is not a cancel). */
  speak(text: string, done: () => void): void;
  cancel(): void;
}

export interface QueueEvents {
  onState(state: PlayState, index: number): void;
  onFinish(): void;
}

export class NarrationQueue {
  private list: string[] = [];
  private at = 0;
  private token = 0;
  private state: PlayState = 'idle';

  constructor(
    private readonly engine: SpeechEngine,
    private readonly events: QueueEvents,
  ) {}

  get index() {
    return this.at;
  }
  get status() {
    return this.state;
  }

  private emit(state: PlayState) {
    this.state = state;
    this.events.onState(state, this.at);
  }

  private say(i: number) {
    this.token += 1;
    this.engine.cancel();
    if (i >= this.list.length) {
      this.emit('idle');
      this.events.onFinish();
      return;
    }
    this.at = i;
    this.emit('playing');
    const mine = this.token;
    this.engine.speak(this.list[i], () => {
      if (mine === this.token) this.say(i + 1);
    });
  }

  load(sentences: string[], startAt = 0, autoplay = false) {
    this.token += 1;
    this.engine.cancel();
    this.list = sentences;
    this.at = Math.min(Math.max(startAt, 0), Math.max(sentences.length - 1, 0));
    this.emit('idle');
    if (autoplay && sentences.length) this.say(this.at);
  }

  play() {
    this.say(this.at);
  }

  /** Pausing keeps the sentence: resume starts it again from its beginning, which reads cleanly. */
  pause() {
    this.token += 1;
    this.engine.cancel();
    this.emit('paused');
  }

  toggle() {
    if (this.state === 'playing') this.pause();
    else this.play();
  }

  jump(i: number) {
    const j = Math.max(0, Math.min(i, this.list.length - 1));
    if (this.state === 'playing') this.say(j);
    else {
      this.at = j;
      this.emit(this.state);
    }
  }

  next() {
    this.jump(this.at + 1);
  }

  prev() {
    this.jump(this.at - 1);
  }

  stop() {
    this.token += 1;
    this.engine.cancel();
    this.emit('idle');
  }
}
