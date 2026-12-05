/**
 * The HeritageGraph mark: a pagoda standing on a knowledge-graph lattice.
 *
 * Redrawn as clean vectors from public/logo.svg, whose roof is an embedded
 * raster and whose file is ~1 MB; that file stays the master artwork. The
 * landing site carries an identical copy (heritage_graph_landing BrandMark) so
 * both apps show the same mark. Colours come from --brand-gold / --brand-teal.
 */

interface BrandMarkProps {
  className?: string;
  /** Accessible name; omit when a visible wordmark sits beside the mark. */
  title?: string;
}

export function BrandMark({ className, title }: BrandMarkProps) {
  return (
    <svg
      viewBox="100 80 1080 1660"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      <g fill="var(--brand-gold)">
        <rect x="626" y="92" width="28" height="140" rx="14" />
        <circle cx="640" cy="222" r="40" />
        <path d="M640 236C600 304 520 360 336 366Q300 368 316 394Q360 462 444 464L836 464Q920 462 964 394Q980 368 944 366C760 360 680 304 640 236Z" />
        <path d="M424 610L856 610C948 642 1056 676 1146 676Q1170 678 1158 698Q1118 764 1036 784Q990 790 856 790L424 790Q290 790 244 784Q162 764 122 698Q110 678 134 676C224 676 332 642 424 610Z" />
      </g>
      <g fill="var(--brand-teal)">
        <rect x="458" y="502" width="364" height="84" />
        <path d="M308 818H974V1064H893V902H388V1064H308Z" />
      </g>
      <path
        d="M642 1007L268 1217M642 1007L1014 1213M642 1007L642 1439M268 1217L642 1439M1014 1213L642 1439M642 1439L269 1645M642 1439L1014 1648M268 1217L269 1645M1014 1213L1014 1648"
        stroke="var(--brand-teal)"
        strokeWidth="52"
        strokeLinecap="round"
        fill="none"
      />
      <g fill="var(--brand-gold)">
        <circle cx="642" cy="1007" r="80" />
        <circle cx="268" cy="1217" r="80" />
        <circle cx="1014" cy="1213" r="80" />
        <circle cx="642" cy="1439" r="80" />
        <circle cx="269" cy="1645" r="80" />
        <circle cx="1014" cy="1648" r="80" />
      </g>
    </svg>
  );
}
