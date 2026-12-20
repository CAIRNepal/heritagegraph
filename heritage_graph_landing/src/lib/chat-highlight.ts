/**
 * Points at a page element the assistant named by id.
 *
 * The server only ever sends an id from its anchor registry; a page marks the
 * matching element with `data-hg-anchor="<id>"`. The id is checked against a
 * slug pattern and looked up by attribute, so no selector text from the server
 * is ever evaluated. An anchor the current page does not carry does nothing.
 */

const ANCHOR_ID = /^[a-z]+(?:-[a-z]+)*$/;
const HIGHLIGHT_ATTR = "data-hg-highlight";
const HIGHLIGHT_MS = 6000;
/** Matches the `hg-point-out` animation in globals.css. */
const LEAVE_MS = 480;

let clear: (() => void) | null = null;

/** A tall element starts at the top (under its scroll margin) so its heading stays in view. */
function scrollBlock(el: HTMLElement, root: Document): ScrollLogicalPosition {
  const viewport = root.defaultView?.innerHeight ?? 0;
  return viewport > 0 && el.getBoundingClientRect().height > viewport * 0.6 ? "start" : "center";
}

/** Scrolls the element into view, moves focus to it and marks it. True when found. */
export function highlightAnchor(anchorId: string, root: Document = document): boolean {
  if (!ANCHOR_ID.test(anchorId)) return false;
  const el = Array.from(root.querySelectorAll<HTMLElement>("[data-hg-anchor]")).find(
    (node) => node.getAttribute("data-hg-anchor") === anchorId,
  );
  if (!el) return false;

  clear?.();
  const reduced = root.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: scrollBlock(el, root) });

  // Move focus for screen readers; give a non-interactive element a temporary tabindex.
  const hadTabindex = el.hasAttribute("tabindex");
  if (!hadTabindex) el.setAttribute("tabindex", "-1");
  el.focus({ preventScroll: true });
  el.setAttribute(HIGHLIGHT_ATTR, "");

  // After the hold, fade the mark out, then remove it.
  let timer = setTimeout(() => {
    el.setAttribute(HIGHLIGHT_ATTR, "leaving");
    timer = setTimeout(() => clear?.(), LEAVE_MS);
  }, HIGHLIGHT_MS);
  clear = () => {
    clearTimeout(timer);
    el.removeAttribute(HIGHLIGHT_ATTR);
    if (!hadTabindex) el.removeAttribute("tabindex");
    clear = null;
  };
  return true;
}

/** Removes the mark now, for example when the visitor starts a new conversation. */
export function clearHighlight(): void {
  clear?.();
}
