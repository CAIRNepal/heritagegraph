import type { CSSProperties } from "react";

const FAR = "M0,300L0,121.8L20,126.2L40,125.8L60,124.0L80,125.1L100,131.0L120,139.7L140,146.7L160,147.5L180,141.6L200,132.4L220,125.4L240,124.4L260,129.0L280,135.6L300,139.8L320,139.8L340,138.1L360,139.2L380,146.6L400,160.0L420,175.3L440,186.9L460,191.5L480,190.2L500,187.0L520,186.2L540,189.2L560,193.0L580,193.4L600,187.2L620,175.5L640,163.0L660,155.0L680,153.9L700,157.9L720,162.5L740,163.3L760,159.6L780,154.5L800,152.4L820,155.7L840,162.8L860,168.7L880,168.7L900,161.3L920,149.1L940,137.4L960,130.2L980,127.7L1000,126.8L1020,123.2L1040,115.0L1060,104.7L1080,97.0L1100,96.4L1120,103.5L1140,114.7L1160,124.8L1180,130.1L1200,130.8L1200,300Z";
const FADE = "linear-gradient(to bottom, black 30%, transparent 100%)";
const NEAR = "M0,300L0,209.9L20,213.9L40,223.0L60,234.0L80,242.4L100,245.2L120,242.7L140,238.0L160,234.8L180,234.7L200,235.9L220,234.9L240,228.8L260,218.0L280,206.0L300,197.3L320,194.4L340,196.3L360,199.4L380,200.0L400,197.1L420,192.7L440,190.4L460,192.7L480,198.6L500,204.4L520,206.1L540,201.8L560,193.4L580,184.9L600,179.8L620,179.1L640,180.2L660,179.7L680,175.6L700,169.2L720,164.5L740,165.1L760,172.0L780,182.9L800,193.4L820,199.9L840,202.3L860,203.3L880,206.3L900,212.9L920,221.4L940,227.8L960,228.8L980,224.2L1000,216.8L1020,211.3L1040,210.4L1060,213.9L1080,218.5L1100,220.8L1120,219.4L1140,216.4L1160,215.4L1180,219.3L1200,227.7L1200,300Z";

/**
 * Misty ridgelines behind the figures: ink at low opacity over the page ground, no new colours.
 * The two layers drift at different rates with a CSS view timeline (see globals.css); browsers
 * without it show them static.
 */
export function InkMist() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 bottom-0 z-0 h-[55%] overflow-hidden"
      style={{ maskImage: FADE, WebkitMaskImage: FADE }}
    >
      <svg viewBox="0 0 1200 300" preserveAspectRatio="none" className="ink-mist absolute inset-0 h-full w-full" style={{ "--drift": "-28px", fill: "var(--ink-wash-3)" } as CSSProperties}>
        <path d={FAR} />
      </svg>
      <svg viewBox="0 0 1200 300" preserveAspectRatio="none" className="ink-mist absolute inset-0 h-full w-full" style={{ "--drift": "-56px", fill: "var(--ink-wash-2)" } as CSSProperties}>
        <path d={NEAR} />
      </svg>
    </div>
  );
}
