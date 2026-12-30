/**
 * The World Heritage Tree: eleven geographic clusters on one banyan, joined by twelve documented
 * grafts. Interface copy (names, intros, graft summaries) lives in `messages/<locale>/tree.json`
 * under the same keys; this file holds structure, layout and record content (endonyms, sources).
 *
 * Clusters are named after geography, never after a viewpoint ("East Asia", not "the East"). The
 * slide order starts at home with the Himalaya and follows the old routes to the Pacific.
 */

export type ClusterKey =
  | "himalaya"
  | "eastAsia"
  | "southeastAsia"
  | "centralAsia"
  | "westAsia"
  | "nile"
  | "subSaharan"
  | "europe"
  | "northAmerica"
  | "centralSouthAmerica"
  | "oceania";

export type BranchFigure =
  | "pagoda"
  | "torii"
  | "angkor"
  | "caravanserai"
  | "ziggurat"
  | "meroe"
  | "stela"
  | "belltower"
  | "mound"
  | "mayaPyramid"
  | "canoe";

export interface Endonym {
  text: string;
  /** BCP 47 tag, so screen readers switch voice and right-to-left scripts get `dir`. */
  lang: string;
  dir?: "rtl";
}

export interface Cluster {
  key: ClusterKey;
  /** URL fragment for the slide's own address. */
  slug: string;
  side: "left" | "right" | "top";
  /** Plate centre in the tree's 1600 x 1000 viewBox. */
  plate: readonly [number, number];
  figure: BranchFigure;
  endonyms: readonly Endonym[];
  /** Explore filter for the branch, only where the published graph already holds its records. */
  exploreCountry?: string;
}

export type GraftLine = "solid" | "dashed" | "knot";

export interface GraftSource {
  label: string;
  href: string;
}

export interface Graft {
  n: number;
  /** One cluster for a knot (a blend inside one branch), two for a line between branches. */
  joins: readonly [ClusterKey] | readonly [ClusterKey, ClusterKey];
  line: GraftLine;
  /** Scholars disagree on the reading; the card says so. */
  debated?: boolean;
  sources: readonly GraftSource[];
}

export const TREE_VIEWBOX = [1600, 940] as const;
export const TRUNK_X = 800;

const R = 1400;
const L = 200;
const ROWS = [176, 296, 416, 536, 656] as const;

/** Slide order: 1 to 11. Slide 0 is the whole tree. */
export const CLUSTERS: readonly Cluster[] = [
  {
    key: "himalaya",
    slug: "himalaya-south-asia",
    side: "right",
    plate: [R, ROWS[2]],
    figure: "pagoda",
    endonyms: [
      { text: "हिमालय", lang: "ne" },
      { text: "दक्षिण एशिया", lang: "ne" },
    ],
    exploreCountry: "NP",
  },
  {
    key: "eastAsia",
    slug: "east-asia",
    side: "right",
    plate: [R, ROWS[0]],
    figure: "torii",
    endonyms: [
      { text: "东亚", lang: "zh-Hans" },
      { text: "東アジア", lang: "ja" },
      { text: "동아시아", lang: "ko" },
    ],
  },
  {
    key: "southeastAsia",
    slug: "southeast-asia",
    side: "right",
    plate: [R, ROWS[1]],
    figure: "angkor",
    endonyms: [
      { text: "Asia Tenggara", lang: "id" },
      { text: "អាស៊ីអាគ្នេយ៍", lang: "km" },
    ],
  },
  {
    key: "centralAsia",
    slug: "central-asia-steppe",
    side: "right",
    plate: [R, ROWS[4]],
    figure: "caravanserai",
    endonyms: [
      { text: "Markaziy Osiyo", lang: "uz" },
      { text: "Орталық Азия", lang: "kk" },
    ],
  },
  {
    key: "westAsia",
    slug: "west-asia",
    side: "right",
    plate: [R, ROWS[3]],
    figure: "ziggurat",
    endonyms: [
      { text: "غرب آسيا", lang: "ar", dir: "rtl" },
      { text: "آسیای غربی", lang: "fa", dir: "rtl" },
      { text: "Batı Asya", lang: "tr" },
    ],
    exploreCountry: "TR",
  },
  {
    key: "nile",
    slug: "nile-north-africa",
    side: "left",
    plate: [L, ROWS[4]],
    figure: "meroe",
    endonyms: [
      { text: "وادي النيل", lang: "ar", dir: "rtl" },
      { text: "ⵜⴰⵎⴰⵣⵖⴰ", lang: "zgh" },
    ],
  },
  {
    key: "subSaharan",
    slug: "sub-saharan-africa",
    side: "left",
    plate: [L, ROWS[3]],
    figure: "stela",
    endonyms: [{ text: "Afrika Kusini mwa Sahara", lang: "sw" }],
  },
  {
    key: "europe",
    slug: "europe",
    side: "left",
    plate: [L, ROWS[1]],
    figure: "belltower",
    endonyms: [
      { text: "Europa", lang: "es" },
      { text: "Ευρώπη", lang: "el" },
    ],
  },
  {
    key: "northAmerica",
    slug: "north-america",
    side: "left",
    plate: [L, ROWS[0]],
    figure: "mound",
    // Community names are added with the community's review, not before.
    endonyms: [],
  },
  {
    key: "centralSouthAmerica",
    slug: "central-south-america-caribbean",
    side: "left",
    plate: [L, ROWS[2]],
    figure: "mayaPyramid",
    endonyms: [{ text: "Abya Yala", lang: "cuk" }],
  },
  {
    key: "oceania",
    slug: "oceania",
    side: "top",
    plate: [TRUNK_X, 70],
    figure: "canoe",
    endonyms: [
      { text: "Te Moana-nui-a-Kiwa", lang: "mi" },
      { text: "Moananuiākea", lang: "haw" },
    ],
  },
];

export const TREE_SLUG = "world-heritage-tree";
export const SLIDE_COUNT = CLUSTERS.length + 1;

export const GRAFTS: readonly Graft[] = [
  {
    n: 1,
    joins: ["centralAsia", "himalaya"],
    line: "solid",
    debated: true,
    sources: [{ label: "Greco-Buddhist art", href: "https://en.wikipedia.org/wiki/Greco-Buddhist_art" }],
  },
  {
    n: 2,
    joins: ["himalaya"],
    line: "knot",
    sources: [{ label: "Kumari", href: "https://en.wikipedia.org/wiki/Kumari_(goddess)" }],
  },
  {
    n: 3,
    joins: ["himalaya", "southeastAsia"],
    line: "solid",
    sources: [{ label: "Angkor Wat", href: "https://en.wikipedia.org/wiki/Angkor_Wat" }],
  },
  {
    n: 4,
    joins: ["himalaya", "eastAsia"],
    line: "solid",
    sources: [{ label: "Shinbutsu bunri", href: "https://en.wikipedia.org/wiki/Shinbutsu_bunri" }],
  },
  {
    n: 5,
    joins: ["westAsia", "centralAsia"],
    line: "solid",
    sources: [{ label: "Smithsonian, Sogdians", href: "https://sogdians.si.edu/" }],
  },
  {
    n: 6,
    joins: ["europe", "nile"],
    line: "solid",
    sources: [
      { label: "Serapis", href: "https://en.wikipedia.org/wiki/Serapis" },
      { label: "UNESCO, Mudéjar Architecture of Aragon", href: "https://whc.unesco.org/en/list/378" },
    ],
  },
  {
    n: 7,
    joins: ["nile"],
    line: "knot",
    sources: [{ label: "UNESCO, Island of Meroe", href: "https://whc.unesco.org/en/list/1336" }],
  },
  {
    n: 8,
    joins: ["westAsia", "subSaharan"],
    line: "solid",
    sources: [
      { label: "Ezana of Axum", href: "https://en.wikipedia.org/wiki/Ezana_of_Axum" },
      { label: "Swahili coast", href: "https://en.wikipedia.org/wiki/Swahili_coast" },
    ],
  },
  {
    n: 9,
    joins: ["subSaharan", "centralSouthAmerica"],
    line: "dashed",
    sources: [
      { label: "Santería", href: "https://en.wikipedia.org/wiki/Santer%C3%ADa" },
      { label: "Candomblé", href: "https://en.wikipedia.org/wiki/Candombl%C3%A9" },
    ],
  },
  {
    n: 10,
    joins: ["europe", "centralSouthAmerica"],
    line: "dashed",
    debated: true,
    sources: [
      {
        label: "UNESCO, Indigenous festivity dedicated to the dead",
        href: "https://ich.unesco.org/en/RL/indigenous-festivity-dedicated-to-the-dead-00054",
      },
    ],
  },
  {
    n: 11,
    joins: ["europe", "northAmerica"],
    line: "dashed",
    sources: [{ label: "Native American Church", href: "https://en.wikipedia.org/wiki/Native_American_Church" }],
  },
  {
    n: 12,
    joins: ["oceania"],
    line: "knot",
    sources: [{ label: "Polynesian Voyaging Society", href: "https://hokulea.com/" }],
  },
];

export function clusterByKey(key: ClusterKey): Cluster {
  const c = CLUSTERS.find((x) => x.key === key);
  if (!c) throw new Error(`Unknown cluster ${key}`);
  return c;
}

export function graftsOf(key: ClusterKey): Graft[] {
  return GRAFTS.filter((g) => (g.joins as readonly ClusterKey[]).includes(key));
}

/** Slide index (0 = the tree) for a URL fragment, or null when the fragment is not a slide. */
export function slideFromHash(hash: string): number | null {
  const slug = decodeURIComponent(hash.replace(/^#/, ""));
  if (slug === TREE_SLUG) return 0;
  const i = CLUSTERS.findIndex((c) => c.slug === slug);
  return i === -1 ? null : i + 1;
}

export function slugOfSlide(index: number): string {
  return index === 0 ? TREE_SLUG : CLUSTERS[index - 1].slug;
}

export type Pt = readonly [number, number];
type Bezier = readonly [Pt, Pt, Pt, Pt];

export function bezierAt([p0, p1, p2, p3]: Bezier, t: number): Pt {
  const u = 1 - t;
  return [
    u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
    u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
  ];
}

/** Where the trunk divides into the crown. */
export const FORK_Y = 600;
export const GROUND_Y = 884;

/**
 * The scaffold limbs: two per side, growing out of the fork and spreading wide under the crown.
 * Every cluster branch grows from one of them, so the tree reads as a crown, not tiers off a spire.
 */
export function scaffold(side: "left" | "right", which: "upper" | "lower"): Bezier {
  const d = side === "right" ? 1 : -1;
  const x = (dx: number) => TRUNK_X + d * dx;
  // The two sides grow differently, so the tree reads as a drawing, not an emblem.
  if (side === "right") {
    return which === "upper"
      ? [[x(30), FORK_Y], [x(64), 462], [x(200), 372], [x(370), 318]]
      : [[x(58), FORK_Y + 46], [x(180), 620], [x(300), 584], [x(446), 592]];
  }
  return which === "upper"
    ? [[x(38), FORK_Y + 6], [x(90), 488], [x(170), 396], [x(322), 348]]
    : [[x(64), FORK_Y + 56], [x(150), 640], [x(280), 610], [x(414), 618]];
}

const ROW_ATTACH: ReadonlyArray<["upper" | "lower", number]> = [
  ["upper", 1],
  ["upper", 0.62],
  ["lower", 0.5],
  ["lower", 0.78],
  ["lower", 1],
];

/** The scaffold limb and the point along it that feed a cluster's branch (none for Oceania). */
export function branchFeed(c: Cluster): { bezier: Bezier; t: number } | null {
  if (c.side === "top") return null;
  const row = ROWS.indexOf(c.plate[1] as (typeof ROWS)[number]);
  const [which, t] = ROW_ATTACH[Math.max(0, row)];
  return { bezier: scaffold(c.side, which), t };
}

/** Where a cluster's branch leaves its scaffold limb (Oceania grows from the top of the fork). */
export function branchOrigin(c: Cluster): Pt {
  if (c.side === "top") return [TRUNK_X, FORK_Y - 30];
  const row = ROWS.indexOf(c.plate[1] as (typeof ROWS)[number]);
  const [which, t] = ROW_ATTACH[Math.max(0, row)];
  return bezierAt(scaffold(c.side, which), t);
}

/** The plate's inner edge, where the branch arrives. */
export const PLATE_W = 320;
export const PLATE_H = 52;
export function branchEnd(c: Cluster): Pt {
  if (c.side === "top") return [TRUNK_X, c.plate[1] + PLATE_H / 2];
  const dir = c.side === "right" ? 1 : -1;
  return [c.plate[0] - (dir * PLATE_W) / 2, c.plate[1] + 4];
}

export interface Camera {
  /** Translation, as a percentage of the stage box. */
  x: number;
  y: number;
  scale: number;
}

/**
 * The camera for a slide: the whole tree on slide 0; on a cluster slide, zoomed onto the branch
 * and its plate, clamped so the stage never shows past the edge of the drawing.
 */
export function cameraFor(index: number, compact = false): Camera {
  if (index === 0) return { x: 0, y: 0, scale: 1 };
  const c = CLUSTERS[index - 1];
  const [W, H] = TREE_VIEWBOX;
  const [ox, oy] = branchOrigin(c);
  const scale = compact ? 2.9 : 2.05;
  // Phones see less of the branch, so the plate (the label) wins the frame.
  const pw = compact ? 0.82 : 0.62;
  const fx = c.side === "top" ? TRUNK_X / W : (c.plate[0] * pw + ox * (1 - pw)) / W;
  const fy = c.side === "top" ? (c.plate[1] + 170) / H : ((c.plate[1] - 18) * 0.78 + oy * 0.22) / H;
  const clamp = (v: number) => Math.min(0, Math.max(1 - scale, v));
  return { x: clamp(0.5 - fx * scale) * 100, y: clamp(0.5 - fy * scale) * 100, scale };
}
