"use client";

import type { CSSProperties, ReactNode } from "react";

import { useT } from "@/lib/use-t";

import s from "./scene.module.css";

/**
 * One small illustrated scene per stage, acted out once each time the stage opens:
 * the record is written, tagged with its source, checked, stamped and joined to the graph.
 * Decorative (the panel beside it says the same in words), so it is hidden from assistive tech.
 * Elements are drawn in their final state; the CSS only animates where they come from.
 */

const at = (ms: number, extra?: Record<string, string>): CSSProperties =>
  ({ "--d": `${ms}ms`, ...extra }) as CSSProperties;

const INK = "fill-foreground";
const MUTED = "stroke-muted-foreground";

function Lines({ x, y, widths, gap = 16, delay = 0, step = 140 }: { x: number; y: number; widths: number[]; gap?: number; delay?: number; step?: number }) {
  return (
    <>
      {widths.map((w, i) => (
        <line
          key={i}
          x1={x}
          y1={y + i * gap}
          x2={x + w}
          y2={y + i * gap}
          pathLength={1}
          strokeWidth={3}
          className={`${MUTED} ${delay >= 0 ? s.draw : ""}`}
          style={at(delay + i * step)}
        />
      ))}
    </>
  );
}

function Card({ x, y, w, h, className = "", style }: { x: number; y: number; w: number; h: number; className?: string; style?: CSSProperties }) {
  return <rect x={x} y={y} width={w} height={h} strokeWidth={1.5} className={`fill-surface-container stroke-border ${className}`} style={style} />;
}

function Tick({ x, y, delay, className = "stroke-teal-ink" }: { x: number; y: number; delay: number; className?: string }) {
  return (
    <path
      d={`M${x} ${y} l4 4 l8 -9`}
      pathLength={1}
      fill="none"
      strokeWidth={2.5}
      strokeLinecap="square"
      className={`${className} ${s.draw}`}
      style={at(delay)}
    />
  );
}

function Person({ cx, cy, className = "", style }: { cx: number; cy: number; className?: string; style?: CSSProperties }) {
  return (
    <g className={className} style={style}>
      <circle cx={cx} cy={cy - 8} r={8} strokeWidth={2} className="fill-background stroke-foreground" />
      <path d={`M${cx - 13} ${cy + 16} q13 -22 26 0`} strokeWidth={2} className="fill-background stroke-foreground" />
    </g>
  );
}

function Graph({ delay, nodes }: { delay: number; nodes: [number, number][] }) {
  return (
    <>
      {nodes.map(([x, y], i) => (
        <line key={`e${i}`} x1={160} y1={100} x2={x} y2={y} pathLength={1} strokeWidth={1.5} className={`stroke-outline ${s.draw}`} style={at(delay + i * 110)} />
      ))}
      {nodes.map(([x, y], i) => (
        <rect key={`n${i}`} x={x - 9} y={y - 9} width={18} height={18} strokeWidth={1.5} className={`fill-background stroke-foreground ${s.pop}`} style={at(delay + 200 + i * 110)} />
      ))}
    </>
  );
}

type Translate = (key: string) => string;

const SCENES: Record<string, (t: Translate) => ReactNode> = {
  "sign-in": (t) => (
    <>
      <Person cx={62} cy={100} className={s.slideL} style={at(0)} />
      <line x1={88} y1={100} x2={132} y2={100} pathLength={1} strokeWidth={2} className={`stroke-outline ${s.draw}`} style={at(300)} />
      <g className={s.pop} style={at(450)}>
        <rect x={140} y={58} width={164} height={32} strokeWidth={1.5} className="fill-background stroke-foreground" />
        <circle cx={156} cy={74} r={6} className="fill-brand-gold" />
        <text x={170} y={78} fontSize={10.5} className={INK}>
          {t("howItWorks.scene.continueGoogle")}
        </text>
      </g>
      <g className={s.pop} style={at(800)}>
        <rect x={140} y={108} width={164} height={32} strokeWidth={1.5} className="fill-background stroke-border" />
        <rect x={156} y={118} width={12} height={12} strokeWidth={1.5} fill="none" className="stroke-foreground" />
        <text x={176} y={128} fontSize={10.5} className={INK}>
          {t("howItWorks.scene.acceptTerms")}
        </text>
      </g>
      <Tick x={157} y={124} delay={1200} />
      <g className={s.fade} style={at(1500)}>
        <rect x={146} y={156} width={88} height={20} className="fill-teal-ink" />
        <text x={190} y={170} fontSize={10} textAnchor="middle" fontWeight={600} className="fill-background">
          {t("howItWorks.scene.contributor")}
        </text>
      </g>
    </>
  ),

  write: (t) => (
    <>
      <Card x={90} y={22} w={140} h={156} className={s.pop} style={at(0)} />
      <line x1={104} y1={44} x2={190} y2={44} pathLength={1} strokeWidth={5} className={`stroke-foreground ${s.draw}`} style={at(250)} />
      <Lines x={104} y={68} widths={[110, 96, 104, 70]} delay={450} step={150} />
      <g className={s.slideR} style={at(1200)}>
        <line x1={186} y1={150} x2={204} y2={150} strokeWidth={1.5} className="stroke-foreground" />
        <rect x={204} y={138} width={82} height={24} className="fill-brand-gold" />
        <text x={245} y={154} fontSize={11} textAnchor="middle" fontWeight={600} className="fill-black">
          {t("howItWorks.scene.sourceCited")}
        </text>
      </g>
    </>
  ),

  pending: (t) => (
    <>
      <Card x={36} y={34} w={112} h={136} />
      <line x1={48} y1={56} x2={116} y2={56} strokeWidth={5} className="stroke-foreground" />
      <Lines x={48} y={78} widths={[86, 74, 80, 56]} delay={-1} />
      <g className={s.pop} style={at(150)}>
        <rect x={46} y={18} width={92} height={22} strokeWidth={1.5} className="fill-background stroke-foreground" />
        <text x={92} y={33} fontSize={10} textAnchor="middle" fontWeight={600} className={INK}>
          {t("howItWorks.scene.pendingReview")}
        </text>
      </g>
      {[50, 100, 150].map((y) => (
        <line key={y} x1={150} y1={100} x2={246} y2={y} strokeWidth={1} strokeDasharray="3 4" className={`stroke-outline ${s.fade}`} style={at(400)} />
      ))}
      {[50, 100, 150].map((y, i) => (
        <circle
          key={`dot${y}`}
          cx={150}
          cy={100}
          r={4}
          className={`fill-teal-ink ${s.travel}`}
          style={at(650 + i * 150, { "--tx": "96px", "--ty": `${y - 100}px` })}
        />
      ))}
      {[50, 100, 150].map((y, i) => (
        <g key={`p${y}`}>
          <Person cx={268} cy={y + 4} />
          <rect x={281} y={y - 16} width={8} height={8} className={`fill-teal-ink ${s.pop}`} style={at(1450 + i * 150)} />
        </g>
      ))}
    </>
  ),

  review: (t) => (
    <>
      <line x1={172} y1={100} x2={210} y2={100} strokeWidth={1.5} strokeDasharray="3 4" className={`stroke-outline ${s.fade}`} style={at(0)} />
      <g>
        <rect x={210} y={38} width={84} height={112} strokeWidth={1.5} className="fill-background stroke-border" />
        <rect x={210} y={38} width={84} height={18} className="fill-brand-gold" />
        <text x={252} y={51} fontSize={10} textAnchor="middle" fontWeight={600} className="fill-black">
          {t("howItWorks.scene.source")}
        </text>
        <Lines x={220} y={72} widths={[60, 50, 64, 40, 54]} gap={14} delay={-1} />
      </g>
      <Card x={40} y={30} w={132} h={140} />
      <Lines x={54} y={64} widths={[92, 80, 88, 70]} gap={24} delay={-1} />
      <Tick x={152} y={60} delay={250} />
      <Tick x={152} y={84} delay={650} />
      <Tick x={152} y={108} delay={1050} />
      <Tick x={152} y={132} delay={1450} />
      <g className={s.scan} style={at(0)}>
        <circle cx={100} cy={136} r={15} strokeWidth={3} className="fill-background/40 stroke-foreground" />
        <line x1={111} y1={147} x2={122} y2={158} strokeWidth={4} strokeLinecap="square" className="stroke-foreground" />
      </g>
    </>
  ),

  accepted: (t) => (
    <>
      <Card x={90} y={22} w={140} h={156} />
      <rect x={90} y={22} width={140} height={156} fill="none" strokeWidth={3} className={`stroke-teal-ink ${s.fade}`} style={at(650)} />
      <line x1={104} y1={44} x2={190} y2={44} strokeWidth={5} className="stroke-foreground" />
      <Lines x={104} y={68} widths={[110, 96, 104, 70]} delay={-1} />
      <g transform="rotate(-9 160 112)">
        <g className={s.stamp} style={at(250)}>
          <rect x={102} y={94} width={116} height={36} className="fill-teal-ink" />
          <rect x={106} y={98} width={108} height={28} fill="none" strokeWidth={1} className="stroke-background" />
          <text x={160} y={117} fontSize={14} textAnchor="middle" fontWeight={700} letterSpacing={2} className="fill-background">
            {t("howItWorks.scene.accepted")}
          </text>
        </g>
      </g>
    </>
  ),

  published: (t) => (
    <>
      <circle cx={160} cy={100} r={26} fill="none" strokeWidth={2} className={`stroke-teal-ink ${s.ripple}`} style={at(1200)} />
      <Graph delay={450} nodes={[[52, 48], [44, 146], [272, 40], [284, 138], [166, 182]]} />
      <rect x={144} y={84} width={32} height={32} className={`fill-teal-ink ${s.shrink}`} style={at(0)} />
      <g className={s.fade} style={at(1300)}>
        {[
          [52, 26, "browse"],
          [272, 18, "openApi"],
          [284, 166, "graph"],
        ].map(([x, y, key]) => (
          <text key={key as string} x={x as number} y={y as number} fontSize={10} textAnchor="middle" className={INK}>
            {t(`howItWorks.scene.${key}`)}
          </text>
        ))}
      </g>
    </>
  ),

  queue: (t) => (
    <>
      {[0, 1, 2, 3].map((lane) => {
        const label = t(`howItWorks.scene.lanes.${lane}`);
        const y = 40 + lane * 40;
        return (
          <g key={label}>
            <text x={16} y={y + 4} fontSize={10} className={INK}>
              {label}
            </text>
            <line x1={84} y1={y} x2={304} y2={y} strokeWidth={1} className="stroke-border" />
            {[0, 1, 2].slice(0, 3 - (lane % 2)).map((c) => (
              <rect
                key={c}
                x={96 + c * 40}
                y={y - 11}
                width={30}
                height={22}
                strokeWidth={1.5}
                className={`fill-surface-container stroke-outline ${s.slideR}`}
                style={at(lane * 120 + c * 70)}
              />
            ))}
          </g>
        );
      })}
      <rect x={96} y={29} width={30} height={22} strokeWidth={2.5} className={`fill-teal-ink stroke-teal-ink ${s.pop}`} style={at(1100)} />
      <text x={96} y={18} fontSize={10} fontWeight={600} className={`fill-teal-ink ${s.fade}`} style={at(1300)}>
        {t("howItWorks.scene.yours")}
      </text>
    </>
  ),

  read: (t) => (
    <>
      {[
        { x: 20, label: t("howItWorks.scene.context"), cls: s.toLeft },
        { x: 115, label: t("howItWorks.scene.submission"), cls: s.pop },
        { x: 210, label: t("howItWorks.scene.decision"), cls: s.toRight },
      ].map(({ x, label, cls }, i) => (
        <g key={label} className={cls} style={at(i === 1 ? 0 : 150)}>
          <rect x={x} y={36} width={90} height={136} strokeWidth={1.5} className={i === 1 ? "fill-surface-container stroke-foreground" : "fill-background stroke-border"} />
          <text x={x + 45} y={56} fontSize={11} textAnchor="middle" fontWeight={600} className={INK}>
            {label}
          </text>
        </g>
      ))}
      <Lines x={32} y={78} widths={[60, 46, 66, 38]} delay={700} step={80} />
      <Lines x={127} y={78} widths={[64, 52, 60, 44, 58]} delay={800} step={80} />
      <g className={s.fade} style={at(1100)}>
        <rect x={222} y={74} width={66} height={18} className="fill-teal-ink" />
        <rect x={222} y={100} width={66} height={18} strokeWidth={1.5} fill="none" className="stroke-border" />
        <rect x={222} y={126} width={66} height={18} strokeWidth={1.5} fill="none" className="stroke-border" />
      </g>
    </>
  ),

  decide: (t) => {
    const rows = [0, 1, 2, 3, 4].map((i) => t(`howItWorks.scene.decide.${i}`));
    return (
      <>
        {rows.map((r, i) => (
          <g key={r} className={s.fade} style={at(i * 70)}>
            <rect x={70} y={22 + i * 32} width={180} height={24} strokeWidth={1.5} className="fill-background stroke-border" />
            <text x={84} y={38 + i * 32} fontSize={11} className={INK}>
              {r}
            </text>
          </g>
        ))}
        <rect x={70} y={22} width={180} height={24} className={`fill-teal-ink ${s.fade}`} style={at(1150)} />
        <text x={84} y={38} fontSize={11} fontWeight={600} className={`fill-background ${s.fade}`} style={at(1150)}>
          {rows[0]}
        </text>
        <rect x={68} y={20} width={184} height={28} fill="none" strokeWidth={3} className={`stroke-teal-ink ${s.pick}`} style={at(400)} />
        <Tick x={226} y={33} delay={1450} className="stroke-background" />
      </>
    );
  },

  conflict: (t) => (
    <>
      <g className={s.slideL} style={at(0)}>
        <Card x={16} y={58} w={104} h={84} />
        <text x={28} y={78} fontSize={11} fontWeight={600} className={INK}>
          {t("howItWorks.scene.claimA")}
        </text>
        <Lines x={28} y={96} widths={[78, 62, 70]} gap={14} delay={-1} />
      </g>
      <g className={s.slideR} style={at(100)}>
        <Card x={200} y={58} w={104} h={84} />
        <text x={212} y={78} fontSize={11} fontWeight={600} className={INK}>
          {t("howItWorks.scene.claimB")}
        </text>
        <Lines x={212} y={96} widths={[70, 80, 56]} gap={14} delay={-1} />
      </g>
      <line x1={120} y1={100} x2={200} y2={100} pathLength={1} strokeWidth={2} className={`stroke-foreground ${s.draw}`} style={at(650)} />
      <g className={s.pop} style={at(1050)}>
        <rect x={124} y={88} width={72} height={24} className="fill-brand-gold" />
        <text x={160} y={104} fontSize={11} textAnchor="middle" fontWeight={600} className="fill-black">
          {t("howItWorks.scene.coexist")}
        </text>
      </g>
      <text x={160} y={170} fontSize={10} textAnchor="middle" className={`fill-muted-foreground ${s.fade}`} style={at(1350)}>
        {t("howItWorks.scene.bothKept")}
      </text>
    </>
  ),

  update: () => (
    <>
      {[[52, 48], [44, 146], [272, 40], [284, 138]].map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <line x1={160} y1={100} x2={x} y2={y} strokeWidth={1.5} className="stroke-outline" />
          <rect x={x - 9} y={y - 9} width={18} height={18} strokeWidth={1.5} className="fill-background stroke-foreground" />
        </g>
      ))}
      <line x1={160} y1={100} x2={166} y2={182} pathLength={1} strokeWidth={1.5} className={`stroke-teal-ink ${s.draw}`} style={at(900)} />
      <rect x={157} y={173} width={18} height={18} className={`fill-teal-ink ${s.pop}`} style={at(1100)} />
      <rect x={144} y={84} width={32} height={32} strokeWidth={1.5} strokeDasharray="4 3" className={`fill-background stroke-foreground ${s.outline}`} style={at(200)} />
      <rect x={144} y={84} width={32} height={32} className={`fill-teal-ink ${s.pop}`} style={at(450)} />
      <circle cx={160} cy={100} r={26} fill="none" strokeWidth={2} className={`stroke-teal-ink ${s.ripple}`} style={at(700)} />
    </>
  ),
};

interface JourneySceneProps {
  stageId: string;
  /** An idle scene keeps its space but draws nothing, so it replays from the start when it opens. */
  idle?: boolean;
}

export function JourneyScene({ stageId, idle = false }: JourneySceneProps) {
  const t = useT();
  const render = SCENES[stageId];
  return (
    <svg viewBox="0 0 320 200" aria-hidden focusable="false" className={`${s.scene} block h-auto w-full`}>
      {!idle && render ? render(t) : null}
    </svg>
  );
}
