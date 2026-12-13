/**
 * The HeritageGraph symbol: a knowledge-graph hub (Graph Teal, gold star) linking
 * tangible heritage (crimson nodes: monument, manuscript, vessel) and intangible
 * heritage (gold nodes: ritual lamp, music, oral tradition) inside one ring.
 *
 * Generated from the brand sheet geometry; public/brand/*.svg are the same drawing
 * with fixed colours. Colours come from the --brand-* tokens in globals.css, so the
 * mark follows light and dark themes. The pictograms are drawn at every size by default
 * (agreed with the maintainers). Pass `detailed={false}` for the plain symbol.
 *
 * `animated` adds the brand motion (globals.css, "Brand mark motion"): the six nodes
 * orbit the hub once with their pictograms kept upright, then each node swells in
 * turn so its pictogram can be read. It plays once on mount; call
 * replayBrandMotion() from lib/brand-motion to play it again (hover, focus).
 * Transforms and opacity only, no loop, and none at all under reduced motion.
 */

import type { CSSProperties } from 'react';

interface BrandMarkProps {
  className?: string;
  /** Accessible name; omit when a visible wordmark sits beside the mark. */
  title?: string;
  /** Draw the pictograms inside the nodes. On by default. */
  detailed?: boolean;
  /** Play the brand motion (detailed drawing only). Use on one mark per page. */
  animated?: boolean;
  /**
   * Small-size cut of the detailed drawing, for marks under about 48px (header,
   * menu, compact footer). Same geometry and pictograms, with heavier lines and
   * the intangible nodes filled gold (as in the plain symbol) so the ring, edges
   * and both node families still read when the 200-unit drawing is scaled down.
   */
  compact?: boolean;
}

const ICON_SCALE = 'scale(0.71)';

/** Nodes in clockwise order from the top left; the order the spotlight visits them. */
const NODES = [
  { cx: 72, cy: 51.5, tangible: true, icon: 'monument' },
  { cx: 128, cy: 51.5, tangible: false, icon: 'lamp' },
  { cx: 156, cy: 100, tangible: false, icon: 'music' },
  { cx: 128, cy: 148.5, tangible: false, icon: 'speech' },
  { cx: 72, cy: 148.5, tangible: true, icon: 'vessel' },
  { cx: 44, cy: 100, tangible: true, icon: 'manuscript' },
] as const;

type Icon = (typeof NODES)[number]['icon'];

function Pictogram({ icon, cx, cy, compact }: { icon: Icon; cx: number; cy: number; compact: boolean }) {
  const transform = `translate(${cx - 8.5} ${cy - 8.5}) ${ICON_SCALE}`;
  // Intangible pictograms are gold on an ivory node, or ivory on a gold node when compact.
  const ink = compact ? 'var(--brand-ivory)' : 'var(--brand-gold)';
  const gold = { fill: 'none', stroke: ink, strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  switch (icon) {
    case 'monument':
      return <path d="M12 3.6 3.6 8.4V10h16.8V8.4z M5.4 11h2.6v6.4H5.4z M10.7 11h2.6v6.4h-2.6z M16 11h2.6v6.4H16z M3.6 18.4h16.8V20.4H3.6z" transform={transform} fill="var(--brand-ivory)" />;
    case 'manuscript':
      return <path d="M2.8 6.4c3.2-.9 6.3-.5 8.4 1.1V19c-2.1-1.5-5.2-1.9-8.4-1.1z M21.2 6.4c-3.2-.9-6.3-.5-8.4 1.1V19c2.1-1.5 5.2-1.9 8.4-1.1z" transform={transform} fill="var(--brand-ivory)" />;
    case 'vessel':
      return <path d="M8.6 3.4h6.8v1.9h-1.4v1.9c3.4.8 5.8 3.6 5.8 6.9 0 3.9-3.4 6.6-7.8 6.6s-7.8-2.7-7.8-6.6c0-3.3 2.4-6.1 5.8-6.9V5.3H8.6z" transform={transform} fill="var(--brand-ivory)" />;
    case 'lamp':
      return <path d="M12 3.2c1.9 2.6 3 4.6 3 6.4a3 3 0 0 1-6 0c0-1.8 1.1-3.8 3-6.4z M3.6 14h16.8c-.8 3.5-4.1 5.9-8.4 5.9S4.4 17.5 3.6 14z" transform={transform} fill={ink} />;
    case 'music':
      return (
        <>
          <path d="M12.5 17.2V4.6c2.4.9 4.6 2.4 5.3 5" transform={transform} {...gold} />
          <path d="M7 17.8a3.4 2.6-20 1 0 6.8-1.2 3.4 2.6-20 1 0-6.8 1.2z" transform={transform} fill={ink} />
        </>
      );
    case 'speech':
      return <path d="M4 5h16v11h-8.6L7.2 19.8V16H4z M8 9h8 M8 12.4h5.6" transform={transform} {...gold} />;
  }
}

export function BrandMark({ className, title, detailed = true, animated = false, compact = false }: BrandMarkProps) {
  const motion = detailed && animated;
  const line = compact ? '3.2' : '1.4';
  return (
    <svg
      viewBox="0 0 200 200"
      xmlns="http://www.w3.org/2000/svg"
      className={[className, motion ? 'hg-mark-play' : null].filter(Boolean).join(' ') || undefined}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {detailed ? (
        <>
          <path d="M107.4 20.34A80 80 0 0 1 106.4 179.74M93.6 179.74A80 80 0 0 1 92.6 20.34" fill="none" stroke="var(--brand-line)" strokeWidth={line} strokeLinecap="round" />
          <path className="hg-mark-poles" d="M83.56 38.5L95.08 25.53M116.44 38.5L104.92 25.53M83.56 161.5L95.75 175.22M116.44 161.5L104.25 175.22" fill="none" stroke="var(--brand-line)" strokeWidth={line} strokeLinecap="round" />
          <g className="hg-mark-orbit">
            <path d="M89.4 51.5L110.6 51.5M89.4 148.5L110.6 148.5M61.4 100L86.6 100M113.4 100L138.6 100M63.3 66.57L52.7 84.93M136.7 66.57L147.3 84.93M52.7 115.07L63.3 133.43M147.3 115.07L136.7 133.43M80.7 66.57L93.3 88.4M119.3 66.57L106.7 88.4M80.7 133.43L93.3 111.6M119.3 133.43L106.7 111.6" fill="none" stroke="var(--brand-line)" strokeWidth={line} strokeLinecap="round" />
            {NODES.map((n, i) => (
              <g key={n.icon} className="hg-mark-node">
                <g className="hg-mark-pop" style={{ '--hg-i': i } as CSSProperties}>
                  {n.tangible ? (
                    <circle cx={n.cx} cy={n.cy} r="15" fill="var(--brand-crimson)" />
                  ) : compact ? (
                    <circle cx={n.cx} cy={n.cy} r="15" fill="var(--brand-gold)" />
                  ) : (
                    <circle cx={n.cx} cy={n.cy} r="14" fill="var(--background)" stroke="var(--brand-gold)" strokeWidth="2" />
                  )}
                  <Pictogram icon={n.icon} cx={n.cx} cy={n.cy} compact={compact} />
                </g>
              </g>
            ))}
          </g>
          <circle cx="100" cy="100" r="11" fill="var(--brand-teal)" />
          <g className="hg-mark-star">
            <path d="M12 2.6 13.9 10.1 21.4 12 13.9 13.9 12 21.4 10.1 13.9 2.6 12 10.1 10.1z" transform="translate(92.5 92.5) scale(0.62)" fill="var(--brand-gold)" />
          </g>
          <path d="M100 15A5 5 0 0 0 100 25z" fill="var(--brand-crimson)" />
          <path d="M100 15A5 5 0 0 1 100 25z" fill="var(--brand-gold)" />
          <circle cx="100" cy="180" r="4" fill="var(--brand-teal)" />
        </>
      ) : (
        <>
          <path d="M108 20.4A80 80 0 0 1 107 179.69M93 179.69A80 80 0 0 1 92 20.4" fill="none" stroke="var(--brand-line)" strokeWidth="2.6" strokeLinecap="round" />
          <path d="M90 51.5L110 51.5M90 148.5L110 148.5M62 100L86 100M114 100L138 100M63 67.09L53 84.41M137 67.09L147 84.41M53 115.59L63 132.91M147 115.59L137 132.91M81 67.09L93 87.88M119 67.09L107 87.88M81 132.91L93 112.12M119 132.91L107 112.12M83.96 38.05L94.69 25.98M116.04 38.05L105.31 25.98M83.96 161.95L95.35 174.77M116.04 161.95L104.65 174.77" fill="none" stroke="var(--brand-line)" strokeWidth="2.6" strokeLinecap="round" />
          <circle cx="72" cy="51.5" r="15" fill="var(--brand-crimson)" />
          <circle cx="44" cy="100" r="15" fill="var(--brand-crimson)" />
          <circle cx="72" cy="148.5" r="15" fill="var(--brand-crimson)" />
          <circle cx="128" cy="51.5" r="15" fill="var(--brand-gold)" />
          <circle cx="156" cy="100" r="15" fill="var(--brand-gold)" />
          <circle cx="128" cy="148.5" r="15" fill="var(--brand-gold)" />
          <circle cx="100" cy="100" r="11" fill="var(--brand-teal)" />
          <path d="M12 2.6 13.9 10.1 21.4 12 13.9 13.9 12 21.4 10.1 13.9 2.6 12 10.1 10.1z" transform="translate(92.5 92.5) scale(0.62)" fill="var(--brand-gold)" />
          <path d="M100 15A5 5 0 0 0 100 25z" fill="var(--brand-crimson)" />
          <path d="M100 15A5 5 0 0 1 100 25z" fill="var(--brand-gold)" />
          <circle cx="100" cy="180" r="4" fill="var(--brand-teal)" />
        </>
      )}
    </svg>
  );
}
