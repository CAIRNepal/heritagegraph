/**
 * One silhouette per branch, the cluster's central ink figure from the plan, in a 64 x 64 box with
 * the ground at y 62. Negative-space detail uses `evenodd` holes. These are schematic, original
 * forms, placeholders for the commissioned mini-murals; each is reviewed with its community before
 * the branch goes live. Sacred images stay out: every figure here is architecture or a vessel.
 */

import { FIGURES } from "@/ink/figures";
import type { BranchFigure } from "./tree-data";

export interface FigureShape {
  d: string;
  rule: "evenodd" | "nonzero";
  /** Transform inside the 64 box, for geometry drawn in another unit. */
  transform?: string;
}

const pagoda = FIGURES.pagoda;
const pagodaScale = 64 / pagoda.viewBox[1];

export const BRANCH_FIGURES: Record<BranchFigure, FigureShape> = {
  // Himalaya and South Asia: Nyatapola's five roofs (reuses the hero's ink pagoda).
  pagoda: {
    d: pagoda.mask,
    rule: "nonzero",
    transform: `translate(${(64 - pagoda.viewBox[0] * pagodaScale) / 2} 0) scale(${pagodaScale})`,
  },
  // East Asia: a torii gate.
  torii: {
    d:
      "M1,9Q32,2 63,9L62,15Q32,9 2,15Z" +
      "M7,21H57V26H7Z" +
      "M14,15H19.5L20.5,62H15Z" +
      "M44.5,15H50L49,62H43.5Z" +
      "M29.5,15H34.5V21H29.5Z",
    rule: "nonzero",
  },
  // Southeast Asia: the five lotus-bud towers of Angkor Wat on a stepped base.
  angkor: {
    d:
      tower(8, 4.5, 28, 47) +
      tower(56, 4.5, 28, 47) +
      tower(19, 5.6, 17, 47) +
      tower(45, 5.6, 17, 47) +
      tower(32, 7.2, 4, 47) +
      "M6,47H58V53H6Z" +
      "M1,53H63V62H1Z" +
      "M29,55H35V62H29Z",
    rule: "evenodd",
  },
  // Central Asia and the Steppe: a camel caravan under a caravanserai arch.
  caravanserai: {
    d:
      "M5,62V16H10V12H14V16H22V12H26V16H38V12H42V16H50V12H54V16H59V62Z" +
      "M19,62V35Q19,24 32,18Q45,24 45,35V62Z" +
      "M22.5,53Q25,45 30,48.5Q33,42.5 36.5,48L39.5,47L41.5,43L43,44L42,50L40,52.5V62H38.4V54.5H27.6V62H26V53.5Z",
    rule: "evenodd",
  },
  // West Asia: a stepped mud-brick ziggurat with its stair.
  ziggurat: {
    d:
      "M3,50H61V62H3Z" +
      "M11,38H53V50H11Z" +
      "M19,26H45V38H19Z" +
      "M26,15H38V26H26Z" +
      "M30.5,38H33.5V50H30.5Z" +
      "M30.5,50H33.5V62H30.5Z",
    rule: "evenodd",
  },
  // Nile Valley and North Africa: Meroë's steep, narrow pyramids.
  meroe: {
    d:
      "M3,62L12,24L21,62Z" +
      "M19,62L30,8L41,62Z" +
      "M39,62L49,20L59,62Z" +
      "M26,52H34V62H26Z" +
      "M0,62H64V64H0Z",
    rule: "nonzero",
  },
  // Sub-Saharan Africa: an Aksumite stela with false windows, a dhow behind.
  stela: {
    d:
      "M20,60V13Q28,2 36,13V60Z" +
      "M24,17H32V21H24Z" +
      "M24,27H32V31H24Z" +
      "M24,37H32V41H24Z" +
      "M25,49H31V58H25Z" +
      "M14,60H42V64H14Z" +
      "M43,57H62L59,61H46Z" +
      "M50,55.5V36L61,55.5Z",
    rule: "evenodd",
  },
  // Europe: a Mudéjar brick bell tower with tile patterns.
  belltower: {
    d:
      "M22,62V19H42V62Z" +
      "M20,19L32,5L44,19Z" +
      "M31.3,5V0H32.7V5Z" +
      "M25.5,31V25Q27.5,22 29.5,25V31Z" +
      "M34.5,31V25Q36.5,22 38.5,25V31Z" +
      "M32,36L35,39L32,42L29,39Z" +
      "M27,45L29.5,47.5L27,50L24.5,47.5Z" +
      "M37,45L39.5,47.5L37,50L34.5,47.5Z" +
      "M29,55H35V62H29Z",
    rule: "evenodd",
  },
  // North America: Monks Mound at Cahokia, with a timber post circle.
  mound: {
    d:
      "M2,62L13,47H26L30,41H47L54,51L62,62Z" +
      "M34,41V34L39,30L44,34V41Z" +
      "M4,44h1.6v10H4Z" +
      "M8,40h1.6v8H8Z" +
      "M56,40h1.6v8H56Z" +
      "M60,44h1.6v10H60Z" +
      "M1,56H63V57.4H1Z",
    rule: "evenodd",
  },
  // Central and South America and the Caribbean: a Maya pyramid and its temple.
  mayaPyramid: {
    d:
      "M5,54H59V62H5Z" +
      "M10,46H54V54H10Z" +
      "M15,38H49V46H15Z" +
      "M20,30H44V38H20Z" +
      "M25,18H39V30H25Z" +
      "M28,10H36V18H28Z" +
      "M29.5,30H34.5V38H29.5Z" +
      "M29.5,38H34.5V46H29.5Z" +
      "M29.5,46H34.5V54H29.5Z" +
      "M29.5,54H34.5V62H29.5Z" +
      "M30,22H34V30H30Z",
    rule: "evenodd",
  },
  // Oceania: a double-hulled voyaging canoe with crab-claw sails, under stars.
  canoe: {
    d:
      "M3,51Q32,59 61,51L58.5,56Q32,63 5.5,56Z" +
      "M9,47H55V50H9Z" +
      "M29,47L13,8Q27,21 44,11Z" +
      "M43,47L37,22Q45,27 55,21Z" +
      "M6,10l1.5,1.5L6,13l-1.5,-1.5Z" +
      "M57,6l1.5,1.5L57,9l-1.5,-1.5Z" +
      "M60,16l1.2,1.2L60,18.4l-1.2,-1.2Z",
    rule: "nonzero",
  },
};

/** A lotus-bud tower: straight sides that swell and close to a point. */
function tower(cx: number, w: number, top: number, base: number): string {
  const h = base - top;
  return (
    `M${cx - w},${base}V${top + h * 0.45}` +
    `Q${cx - w * 1.15},${top + h * 0.12} ${cx},${top}` +
    `Q${cx + w * 1.15},${top + h * 0.12} ${cx + w},${top + h * 0.45}` +
    `V${base}Z`
  );
}
