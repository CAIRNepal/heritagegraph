/**
 * Reads a reply from the visitor's own model (bring your own key) the way the
 * server reads its own (apps/assistant/services/chat_completion.py): the last
 * two lines may be `STORY: <story_id>` and `ROUTE: <route_id>`. Both ids are
 * looked up in the tables the server returned for this turn
 * (`/assistant/context/`), so the model never writes a URL here either.
 */

import type { NavigateAction, StoryOfferAction } from '../assistant-client';

function splitTrailer(text: string, label: string): { text: string; id: string | null } {
  const lines = (text ?? '').trimEnd().split(/\r?\n/);
  const last = (lines[lines.length - 1] ?? '').trim();
  if (!last.toUpperCase().startsWith(`${label}:`)) return { text: (text ?? '').trim(), id: null };
  const raw = last.slice(last.indexOf(':') + 1).trim();
  const body = lines.slice(0, -1).join('\n').trim();
  return { text: body, id: ['none', 'null', '-', ''].includes(raw.toLowerCase()) ? null : raw };
}

/** Splits the `ROUTE:` line, then the `STORY:` line before it, off a reply. */
export function parseTrailers(raw: string): { text: string; route: string | null; story: string | null } {
  const r = splitTrailer(raw, 'ROUTE');
  const s = splitTrailer(r.text, 'STORY');
  return { text: s.text, route: r.id, story: s.id };
}

/**
 * The route the reply names, from the server's table. Plain route ids are
 * case-insensitive; `record:<ref>` and `tell:<ref>` keep the ref's case.
 */
export function resolveRoute(
  id: string | null,
  routes: Record<string, NavigateAction>,
): NavigateAction | null {
  if (!id) return null;
  const colon = id.indexOf(':');
  const key = colon > 0 ? `${id.slice(0, colon).toLowerCase()}:${id.slice(colon + 1).trim()}` : id.toLowerCase();
  return Object.prototype.hasOwnProperty.call(routes, key) ? routes[key] : null;
}

// Phrases that ask the assistant to move the visitor, in English and Nepali.
const NAV_INTENT =
  /\b(take me|bring me|go to|go back to|open (the|my|up)|navigate|show me the|show me my|switch to)\b|लैजानु|लैजाऊ|खोल्नु|देखाउनु/i;
// A request to hear one, not any mention of the word ("What is the story library?").
const STORY_INTENT =
  /\b(tell|read|narrate|play|hear|listen to)\b[^.?!]{0,40}\b(story|stories|tale)\b|\bnarrate\b|(कथा|कहानी)\s*(सुनाउ|भन|पढ)/i;

/** True when the visitor's message asks to be taken to a page. */
export function asksToNavigate(text: string): boolean {
  return NAV_INTENT.test(text);
}

/** True when the visitor's message asks to hear a story. */
export function asksForStory(text: string): boolean {
  return STORY_INTENT.test(text);
}

export type FollowUp =
  | { kind: 'navigate'; action: NavigateAction }
  | { kind: 'story'; action: StoryOfferAction }
  | null;

/**
 * What the panel should do on its own after a reply, given what the visitor
 * asked. Only an explicit request moves the visitor; otherwise the actions
 * stay as buttons. A story request prefers story mode for a record (`tell`),
 * then a guided story the assistant offered.
 */
export function followUpFor(
  userText: string,
  actions: readonly (NavigateAction | StoryOfferAction | { type: string })[],
): FollowUp {
  const navs = actions.filter((a): a is NavigateAction => a.type === 'navigate');
  const offers = actions.filter((a): a is StoryOfferAction => a.type === 'story_offer');
  if (asksForStory(userText)) {
    const telling = navs.find((a) => a.route_id === 'tell' || a.route_id === 'stories');
    if (telling) return { kind: 'navigate', action: telling };
    if (offers[0]) return { kind: 'story', action: offers[0] };
  }
  if (asksToNavigate(userText) && navs[0]) return { kind: 'navigate', action: navs[0] };
  return null;
}

export function resolveStoryOffer(
  id: string | null,
  stories: Record<string, StoryOfferAction>,
): StoryOfferAction | null {
  if (!id) return null;
  const key = id.toLowerCase();
  return Object.prototype.hasOwnProperty.call(stories, key) ? stories[key] : null;
}
