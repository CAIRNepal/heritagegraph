import type { SVGProps } from "react";

/**
 * HeritageGraph icon set (41 line icons, 24px grid, 1.65 stroke, currentColor).
 * Source SVGs live in public/icons/. Regenerate this file from them; do not hand-edit.
 * Documented in docs/en/guides/icons.md.
 */
export type HgIconName = "analytics" | "artifact" | "calendar" | "chaitya" | "community" | "consecration" | "contribute" | "craft" | "custody-transfer" | "dance" | "datasets" | "deity" | "document" | "download" | "enshrinement" | "festival" | "filter" | "food" | "graph" | "help" | "heritage-site" | "history" | "home" | "language" | "manuscript" | "map" | "mountain" | "music" | "ontology" | "oral-history" | "person" | "place" | "production" | "provenance" | "rest-house" | "ritual" | "search" | "settings" | "stupa" | "temple" | "upload";

const SHAPES: Record<HgIconName, React.ReactNode> = {
  "analytics": (
    <><path d="M3 21h18M5 18v-6h4v6m3 0V7h4v11m3 0V3h2v15"/></>
  ),
  "artifact": (
    <><path d="M7 3h10l-2 5c5 3 6 7 3 11H6C3 15 4 11 9 8L7 3zm-2 10h14"/></>
  ),
  "calendar": (
    <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6m10-6v6M3 10h18"/></>
  ),
  "chaitya": (
    <><path d="M3 21h18M5 21V11q7-12 14 0v10M9 21v-8q3-6 6 0v8"/></>
  ),
  "community": (
    <><circle cx="9" cy="7" r="3"/><path d="M2 20v-2a7 7 0 0 1 14 0v2M16 4a3 3 0 0 1 0 6m2 4a6 6 0 0 1 4 6"/></>
  ),
  "consecration": (
    <><path d="M8 10h8l-1 3 4 5-2 3H7l-2-3 4-5-1-3zm4 0V3m0 5c-5 0-6-3-6-5 4 0 6 2 6 5zm0 0c5 0 6-3 6-5-4 0-6 2-6 5z"/></>
  ),
  "contribute": (
    <><path d="M12 4v16M4 12h16"/><circle cx="12" cy="12" r="10"/></>
  ),
  "craft": (
    <><path d="M3 20L15 8m-4-4 3-2 7 7-2 3-8-8zm-7 9 7 7M3 17l4 4"/></>
  ),
  "custody-transfer": (
    <><path d="M3 7h17l-4-4m4 4-4 4M21 17H4l4-4m-4 4 4 4"/></>
  ),
  "dance": (
    <><circle cx="13" cy="4" r="2"/><path d="M4 7l8 4 7-5M12 11l-2 5-5 4m7-9 4 6 5 3"/></>
  ),
  "datasets": (
    <><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0"/></>
  ),
  "deity": (
    <><circle cx="12" cy="8" r="4"/><path d="M12 1v2m-8 1 2 2m14-2-2 2M5 21v-3a7 7 0 0 1 14 0v3M2 21h20"/></>
  ),
  "document": (
    <><path d="M5 3h10l4 4v14H5V3zm10 0v4h4M8 11h8m-8 4h8m-8 3h4"/></>
  ),
  "download": (
    <><path d="M12 3v12m-5-5 5 5 5-5M3 16v5h18v-5"/></>
  ),
  "enshrinement": (
    <><path d="M4 21V9l8-6 8 6v12H4z"/><circle cx="12" cy="13" r="2"/><path d="M9 20v-2a3 3 0 0 1 6 0v2"/></>
  ),
  "festival": (
    <><path d="M3 5c6 5 12 5 18 0M5 7l2 7 4-5m3 0 3 5 2-7M12 16v5M9.5 18.5h5"/></>
  ),
  "filter": (
    <><path d="M3 3h18l-7 9v8l-4 2V12z"/></>
  ),
  "food": (
    <><path d="M3 12h18a9 9 0 0 1-18 0zm5 8h8M8 3c-3 4 3 4 0 7m4-7c-3 4 3 4 0 7m4-7c-3 4 3 4 0 7"/></>
  ),
  "graph": (
    <><path d="m12 5-7 13m7-13 7 13M5 18h14"/><circle cx="12" cy="4" r="3" fill="none"/><circle cx="5" cy="19" r="3" fill="none"/><circle cx="19" cy="19" r="3" fill="none"/></>
  ),
  "help": (
    <><circle cx="12" cy="12" r="10"/><path d="M9 8a3 3 0 1 1 4 3c-1 1-1 1-1 3m0 3h.01"/></>
  ),
  "heritage-site": (
    <><path d="M3 21h18M5 21V10l7-6 7 6v11M9 21v-7h6v7M3 10h18"/></>
  ),
  "history": (
    <><path d="M3 11a9 9 0 1 1 2 7M3 4v7h7m2-5v6l4 2"/></>
  ),
  "home": (
    <><path d="M3 10l9-7 9 7v11h-6v-7H9v7H3z"/></>
  ),
  "language": (
    <><path d="M3 5h12M9 3v2m4 0c-1 6-5 9-10 12m3-9c2 4 5 6 9 8m-1 5 4-10 4 10m-6-3h4"/></>
  ),
  "manuscript": (
    <><path d="M4 3h13a3 3 0 0 1 3 3v15H7a3 3 0 0 1-3-3V3zm0 15a3 3 0 0 1 3-3h13M8 7h8M8 10h6"/></>
  ),
  "map": (
    <><path d="m3 5 6-3 6 3 6-3v17l-6 3-6-3-6 3zM9 2v17m6-14v17"/></>
  ),
  "mountain": (
    <><path d="M2 20l8-13 4 6 3-4 5 11H2zM7 12l3 2 2-2"/></>
  ),
  "music": (
    <><path d="M9 18V5l12-3v13M9 8l12-3"/><ellipse cx="6" cy="18" rx="3" ry="2"/><ellipse cx="18" cy="15" rx="3" ry="2"/></>
  ),
  "ontology": (
    <><rect x="9" y="2" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="16" y="16" width="6" height="6" rx="1"/><path d="M12 8v4H5v4m7-4h7v4"/></>
  ),
  "oral-history": (
    <><path d="M4 4h16v12H9l-5 4V4zM8 10h2m4 0h2"/></>
  ),
  "person": (
    <><circle cx="12" cy="7" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/></>
  ),
  "place": (
    <><path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0z"/><circle cx="12" cy="10" r="3"/></>
  ),
  "production": (
    <><path d="M3 21l13-13M12 4l4-2 6 6-2 4-8-8z"/></>
  ),
  "provenance": (
    <><circle cx="6" cy="4" r="2"/><circle cx="6" cy="20" r="2"/><circle cx="18" cy="8" r="2"/><path d="M6 6v12m0-7c8 0 12 0 12-1"/></>
  ),
  "rest-house": (
    <><path d="M3 9h18l-9-6-9 6zm2 0v12m5-12v12m4-12v12m5-12v12M3 21h18"/></>
  ),
  "ritual": (
    <><path d="M3 14h18c-1 5-4 7-9 7s-8-2-9-7zm9 0c-5-4 2-6 0-11 5 5 5 8 0 11z"/></>
  ),
  "search": (
    <><circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/></>
  ),
  "settings": (
    <><path d="m10 2 4 0 1 3 3 1 3 0 2 4-2 2v2l2 2-2 4-3 0-3 1-1 2h-4l-1-2-3-1H3l-2-4 2-2v-2l-2-2 2-4h3l3-1z" transform="translate(1 1) scale(.92)"/><circle cx="12" cy="12" r="3"/></>
  ),
  "stupa": (
    <><path d="M3 21h18v-3H3zM5 18a7 7 0 0 1 14 0M9 11h6V8H9zM9 8l3-6 3 6"/></>
  ),
  "temple": (
    <><path d="M3 21h18M6 21v-6m12 6v-6M4 15h16l-8-5-8 5zm3-5h10l-5-5-5 5zm5-5V2M10 21v-4h4v4"/></>
  ),
  "upload": (
    <><path d="M12 16V4m-5 5 5-5 5 5M3 16v5h18v-5"/></>
  ),
};

export const HG_ICON_NAMES = Object.keys(SHAPES) as HgIconName[];

export interface HgIconProps extends Omit<SVGProps<SVGSVGElement>, "name"> {
  name: HgIconName;
  size?: number | string;
  /** Accessible name. Leave empty for decorative icons (hidden from assistive tech). */
  label?: string;
}

export function HgIcon({ name, size = 20, label, className, ...rest }: HgIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.65}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      role={label ? "img" : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
      focusable="false"
      {...rest}
    >
      {SHAPES[name]}
    </svg>
  );
}
