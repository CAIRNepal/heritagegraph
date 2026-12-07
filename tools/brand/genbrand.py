"""Generate HeritageGraph brand assets from the brand sheet geometry.

usage: python tools/brand/genbrand.py <repo root> [fonts dir]
       node tools/brand/genico.mjs <repo root> heritage_graph_ui/node_modules/sharp

Outputs (per app public dir): brand/*.svg, favicon.svg, icon PNGs; and the
BrandMark TSX for both apps. Rasterising + ICO packing is done by genico.mjs.
"""
import math
import os
import sys

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = sys.argv[1]
APPS = {
    "ui": os.path.join(REPO, "heritage_graph_ui"),
    "landing": os.path.join(REPO, "heritage_graph_landing"),
}

CRIMSON = "#9E2B25"
CRIMSON_DARK = "#C4463B"
GOLD = "#C79A3B"
TEAL = "#0E3B43"
NIGHT = "#0C2B31"
IVORY = "#F7F3EA"

# ---------- geometry (viewBox 0 0 200 200, centre 100,100) ----------
C = 100.0
RING = 80.0
HEX = 56.0
NODE = 15.0
HUB = 11.0
TOP_DOT = 5.0
BOT_DOT = 4.0
LINE_W = 1.4
OUTLINE_W = 2.0

def pt(angle_deg, r=HEX):
    a = math.radians(angle_deg)
    return (C + r * math.cos(a), C + r * math.sin(a))

# y-down angles
NODES = {
    "R": pt(0), "BR": pt(60), "BL": pt(120), "L": pt(180), "TL": pt(240), "TR": pt(300),
}
TOP = (C, C - RING)
BOT = (C, C + RING)
HUBP = (C, C)

RAD = {k: NODE for k in NODES}
RAD["HUB"] = HUB
RAD["TOP"] = TOP_DOT
RAD["BOT"] = BOT_DOT
POS = dict(NODES, HUB=HUBP, TOP=TOP, BOT=BOT)

EDGES = [
    ("TL", "TR"), ("BL", "BR"), ("L", "HUB"), ("HUB", "R"),
    ("TL", "L"), ("TR", "R"), ("L", "BL"), ("R", "BR"),
    ("TL", "HUB"), ("TR", "HUB"), ("BL", "HUB"), ("BR", "HUB"),
    ("TL", "TOP"), ("TR", "TOP"), ("BL", "BOT"), ("BR", "BOT"),
]

def f(v):
    s = f"{v:.2f}".rstrip("0").rstrip(".")
    return s if s != "-0" else "0"

def edge_path(gap):
    d = []
    for a, b in EDGES:
        (x1, y1), (x2, y2) = POS[a], POS[b]
        L = math.hypot(x2 - x1, y2 - y1)
        ux, uy = (x2 - x1) / L, (y2 - y1) / L
        s1, s2 = RAD[a] + gap, RAD[b] + gap
        d.append(f"M{f(x1+ux*s1)} {f(y1+uy*s1)}L{f(x2-ux*s2)} {f(y2-uy*s2)}")
    return "".join(d)

def ring_path(gap):
    # two arcs, leaving gaps around the top and bottom dots
    gt = math.asin((TOP_DOT + gap) / RING)
    gb = math.asin((BOT_DOT + gap) / RING)
    # angles measured from top, clockwise
    def p(theta):
        return (C + RING * math.sin(theta), C - RING * math.cos(theta))
    r = f(RING)
    a1, a2 = p(gt), p(math.pi - gb)
    b1, b2 = p(math.pi + gb), p(2 * math.pi - gt)
    return (f"M{f(a1[0])} {f(a1[1])}A{r} {r} 0 0 1 {f(a2[0])} {f(a2[1])}"
            f"M{f(b1[0])} {f(b1[1])}A{r} {r} 0 0 1 {f(b2[0])} {f(b2[1])}")

# pictograms drawn in a 24x24 box, placed centred on a node at scale
GLYPH = {
    # tangible (ivory on crimson): monument, manuscript, vessel
    "TL": ('fill', "M12 3.6 3.6 8.4V10h16.8V8.4z M5.4 11h2.6v6.4H5.4z M10.7 11h2.6v6.4h-2.6z M16 11h2.6v6.4H16z M3.6 18.4h16.8V20.4H3.6z"),
    "L": ('fill', "M2.8 6.4c3.2-.9 6.3-.5 8.4 1.1V19c-2.1-1.5-5.2-1.9-8.4-1.1z M21.2 6.4c-3.2-.9-6.3-.5-8.4 1.1V19c2.1-1.5 5.2-1.9 8.4-1.1z"),
    "BL": ('fill', "M8.6 3.4h6.8v1.9h-1.4v1.9c3.4.8 5.8 3.6 5.8 6.9 0 3.9-3.4 6.6-7.8 6.6s-7.8-2.7-7.8-6.6c0-3.3 2.4-6.1 5.8-6.9V5.3H8.6z"),
    # intangible (gold on ivory): ritual lamp, music, oral tradition
    "TR": ('fill', "M12 3.2c1.9 2.6 3 4.6 3 6.4a3 3 0 0 1-6 0c0-1.8 1.1-3.8 3-6.4z M3.6 14h16.8c-.8 3.5-4.1 5.9-8.4 5.9S4.4 17.5 3.6 14z"),
    "R": ('mixed', "M12.5 17.2V4.6c2.4.9 4.6 2.4 5.3 5", "M7 17.8a3.4 2.6-20 1 0 6.8-1.2 3.4 2.6-20 1 0-6.8 1.2z"),
    "BR": ('stroke', "M4 5h16v11h-8.6L7.2 19.8V16H4z M8 9h8 M8 12.4h5.6"),
}
STAR = "M12 2.6 13.9 10.1 21.4 12 13.9 13.9 12 21.4 10.1 13.9 2.6 12 10.1 10.1z"

def place(key, size):
    x, y = POS[key]
    s = size / 24
    return f"translate({f(x - 12*s)} {f(y - 12*s)}) scale({f(s)})"

def symbol_svg(c, detailed=True, react=False):
    """Return inner SVG markup for the symbol. c: colour map (strings may be CSS vars)."""
    attr = (lambda k: {"stroke-width": "strokeWidth", "stroke-linecap": "strokeLinecap",
                       "stroke-linejoin": "strokeLinejoin"}.get(k, k)) if react else (lambda k: k)
    def a(**kw):
        return " ".join(f'{attr(k.replace("_", "-"))}="{v}"' for k, v in kw.items())
    out = []
    lw = LINE_W if detailed else 2.6
    gap = 2.4 if detailed else 3.0
    out.append(f'<path d="{ring_path(gap)}" {a(fill="none", stroke=c["line"], stroke_width=f(lw), stroke_linecap="round")} />')
    out.append(f'<path d="{edge_path(gap)}" {a(fill="none", stroke=c["line"], stroke_width=f(lw), stroke_linecap="round")} />')
    for k in ("TL", "L", "BL"):
        x, y = POS[k]
        out.append(f'<circle cx="{f(x)}" cy="{f(y)}" r="{f(NODE)}" {a(fill=c["crimson"])} />')
    for k in ("TR", "R", "BR"):
        x, y = POS[k]
        if detailed:
            out.append(f'<circle cx="{f(x)}" cy="{f(y)}" r="{f(NODE - OUTLINE_W/2)}" {a(fill=c["ground"], stroke=c["gold"], stroke_width=f(OUTLINE_W))} />')
        else:
            out.append(f'<circle cx="{f(x)}" cy="{f(y)}" r="{f(NODE)}" {a(fill=c["gold"])} />')
    out.append(f'<circle cx="{f(C)}" cy="{f(C)}" r="{f(HUB)}" {a(fill=c["teal"])} />')
    out.append(f'<path d="{STAR}" transform="{place("HUB", 15)}" {a(fill=c["gold"])} />')
    # top dot: crimson left half, gold right half; bottom dot teal
    tx, ty = TOP
    r = TOP_DOT
    out.append(f'<path d="M{f(tx)} {f(ty-r)}A{f(r)} {f(r)} 0 0 0 {f(tx)} {f(ty+r)}z" {a(fill=c["crimson"])} />')
    out.append(f'<path d="M{f(tx)} {f(ty-r)}A{f(r)} {f(r)} 0 0 1 {f(tx)} {f(ty+r)}z" {a(fill=c["gold"])} />')
    out.append(f'<circle cx="{f(BOT[0])}" cy="{f(BOT[1])}" r="{f(BOT_DOT)}" {a(fill=c["teal"])} />')
    if detailed:
        for k, g in GLYPH.items():
            ink = c["ivory"] if k in ("TL", "L", "BL") else c["gold"]
            tr = place(k, 17)
            if g[0] == "fill":
                out.append(f'<path d="{g[1]}" transform="{tr}" {a(fill=ink)} />')
            elif g[0] == "stroke":
                out.append(f'<path d="{g[1]}" transform="{tr}" {a(fill="none", stroke=ink, stroke_width="1.9", stroke_linecap="round", stroke_linejoin="round")} />')
            else:
                out.append(f'<path d="{g[1]}" transform="{tr}" {a(fill="none", stroke=ink, stroke_width="1.9", stroke_linecap="round", stroke_linejoin="round")} />')
                out.append(f'<path d="{g[2]}" transform="{tr}" {a(fill=ink)} />')
    return "\n".join(out)

LIGHT = dict(line=TEAL, crimson=CRIMSON, gold=GOLD, teal=TEAL, ivory=IVORY, ground=IVORY)
DARK = dict(line="#8FB3B8", crimson=CRIMSON_DARK, gold=GOLD, teal="#16505A", ivory=IVORY, ground=NIGHT)

def svg_doc(inner, vb, w=None, h=None, title="HeritageGraph"):
    size = f' width="{w}" height="{h}"' if w else ""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}"{size} role="img" aria-label="{title}">'
            f"<title>{title}</title>\n{inner}\n</svg>\n")

# ---------- text to outlines ----------
def load(path, wght):
    font = TTFont(path)
    return instantiateVariableFont(font, {"wght": wght})

def kern_table(font):
    """Collect simple glyph-pair kerning from GPOS PairPos format 1 and 2."""
    pairs = {}
    if "GPOS" not in font:
        return pairs
    gpos = font["GPOS"].table
    for lookup in gpos.LookupList.Lookup:
        subs = lookup.SubTable
        for st in subs:
            if lookup.LookupType == 9:
                st = st.ExtSubTable
            if getattr(st, "LookupType", lookup.LookupType) != 2:
                continue
            cov = st.Coverage.glyphs
            if st.Format == 1:
                for i, first in enumerate(cov):
                    for pvr in st.PairSet[i].PairValueRecord:
                        v = pvr.Value1
                        if v is not None and getattr(v, "XAdvance", 0):
                            pairs.setdefault((first, pvr.SecondGlyph), v.XAdvance)
            elif st.Format == 2:
                cd1 = st.ClassDef1.classDefs
                cd2 = st.ClassDef2.classDefs
                for first in cov:
                    c1 = cd1.get(first, 0)
                    rec = st.Class1Record[c1]
                    for second, c2 in list(cd2.items()):
                        v = rec.Class2Record[c2].Value1
                        if v is not None and getattr(v, "XAdvance", 0):
                            pairs.setdefault((first, second), v.XAdvance)
    return pairs

def text_path(font, kerns, text, x, y, size, tracking_em=0.0):
    upm = font["head"].unitsPerEm
    scale = size / upm
    cmap = font.getBestCmap()
    gs = font.getGlyphSet()
    hmtx = font["hmtx"]
    pen = SVGPathPen(gs)
    cx = 0.0
    prev = None
    for ch in text:
        gname = cmap.get(ord(ch))
        if gname is None:
            continue
        if prev is not None:
            cx += kerns.get((prev, gname), 0)
        tp = TransformPen(pen, (scale, 0, 0, -scale, x + cx * scale, y))
        gs[gname].draw(tp)
        cx += hmtx[gname][0] + tracking_em * upm
        prev = gname
    width = (cx - tracking_em * upm) * scale
    return pen.getCommands(), width

def main():
    # Fonts dir: third argument, or tools/brand/fonts (not committed; see docs/en/guides/brand-and-theme.md).
    fonts = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, "fonts")
    corm = load(os.path.join(fonts, "Cormorant.ttf"), 600)
    jost = load(os.path.join(fonts, "Jost.ttf"), 500)
    ck, jk = kern_table(corm), kern_table(jost)

    def horizontal(c, word1, word2, tag):
        # symbol 200 units tall at origin; wordmark to the right, like the brand sheet
        # Proportions measured from the brand sheet: cap height ~0.31 of the symbol,
        # divider midway, tagline ~0.84 of the wordmark's width, below the descenders.
        size = 98
        base = 104
        p1, w1 = text_path(corm, ck, "Heritage", 0, 0, size)
        p2, w2 = text_path(corm, ck, "Graph", 0, 0, size)
        tx = 266
        text = "CONNECTING PEOPLE, CULTURE, AND HISTORY"
        _, tw1 = text_path(jost, jk, text, 0, 0, 10, 0.3)
        tsize = 10 * 0.84 * (w1 + w2) / tw1
        tagp, tw = text_path(jost, jk, text, 0, 0, tsize, 0.3)
        width = tx + w1 + w2 + 8
        inner = [f'<g>{symbol_svg(c)}</g>',
                 f'<path d="M225 26V174" stroke="{GOLD}" stroke-width="1.4" />',
                 f'<path d="{p1}" transform="translate({f(tx)} {base})" fill="{word1}" />',
                 f'<path d="{p2}" transform="translate({f(tx + w1)} {base})" fill="{word2}" />',
                 f'<path d="{tagp}" transform="translate({f(tx + 2)} 150)" fill="{tag}" />']
        return svg_doc("\n".join(inner), f"0 0 {f(width)} 200")

    def wordmark_only(word1, word2):
        p1, w1 = text_path(corm, ck, "Heritage", 0, 0, 100)
        p2, w2 = text_path(corm, ck, "Graph", 0, 0, 100)
        return svg_doc(f'<path d="{p1}" transform="translate(0 90)" fill="{word1}" />\n'
                       f'<path d="{p2}" transform="translate({f(w1)} 90)" fill="{word2}" />',
                       f"0 0 {f(w1 + w2 + 2)} 120")

    # Favicon (below 32px): the teal disc is the ring; six heavy nodes and the gold
    # hub star, no hairlines, so it survives 16px.
    fav = [f'<circle cx="100" cy="100" r="99" fill="{TEAL}" />']
    fav_hex = 60
    for i, ang in enumerate((240, 180, 120, 300, 0, 60)):
        x, y = pt(ang, fav_hex)
        fav.append(f'<circle cx="{f(x)}" cy="{f(y)}" r="23" fill="{CRIMSON_DARK if i < 3 else GOLD}" />')
    fav.append(f'<path d="{STAR}" transform="translate(70 70) scale(2.5)" fill="{GOLD}" />')
    favicon = svg_doc("\n".join(fav), "0 0 200 200")

    files = {
        "brand/hg-symbol.svg": svg_doc(symbol_svg(LIGHT), "0 0 200 200"),
        "brand/hg-symbol-dark.svg": svg_doc(symbol_svg(DARK), "0 0 200 200"),
        "brand/hg-symbol-simple.svg": svg_doc(symbol_svg(LIGHT, detailed=False), "0 0 200 200"),
        "brand/hg-logo-horizontal.svg": horizontal(LIGHT, CRIMSON, TEAL, TEAL),
        "brand/hg-logo-horizontal-dark.svg": horizontal(DARK, CRIMSON_DARK, IVORY, IVORY),
        "brand/hg-wordmark.svg": wordmark_only(CRIMSON, TEAL),
        "favicon.svg": favicon,
    }
    for app, root in APPS.items():
        for rel, body in files.items():
            p = os.path.join(root, "public", rel)
            os.makedirs(os.path.dirname(p), exist_ok=True)
            with open(p, "w", encoding="utf-8", newline="\n") as fh:
                fh.write(body)

    # React component: CSS-variable colours so the mark follows the theme.
    V = dict(line="var(--brand-line)", crimson="var(--brand-crimson)", gold="var(--brand-gold)",
             teal="var(--brand-teal)", ivory="var(--brand-ivory)", ground="var(--background)")
    full = symbol_svg(V, True, react=True).replace(' />', ' />')
    simple = symbol_svg(V, False, react=True)
    def indent(s, n):
        return "\n".join(" " * n + line for line in s.splitlines())
    for app, q in (("ui", "'"), ("landing", '"')):
        name = "brand-mark.tsx" if app == "ui" else "BrandMark.tsx"
        semi = ";"
        tsx = f'''/**
 * The HeritageGraph symbol: a knowledge-graph hub (Graph Teal, gold star) linking
 * tangible heritage (crimson nodes: monument, manuscript, vessel) and intangible
 * heritage (gold nodes: ritual lamp, music, oral tradition) inside one ring.
 *
 * Generated from the brand sheet geometry; public/brand/*.svg are the same drawing
 * with fixed colours. Colours come from the --brand-* tokens in globals.css, so the
 * mark follows light and dark themes. Below 64px the brand rules call for the
 * symbol without pictograms; that is the default here. Pass `detailed` for 64px+.
 */

interface BrandMarkProps {{
  className?: string{semi}
  /** Accessible name; omit when a visible wordmark sits beside the mark. */
  title?: string{semi}
  /** Draw the pictograms inside the nodes. Use only at 64px and larger. */
  detailed?: boolean{semi}
}}

export function BrandMark({{ className, title, detailed = false }}: BrandMarkProps) {{
  return (
    <svg
      viewBox="0 0 200 200"
      xmlns="http://www.w3.org/2000/svg"
      className={{className}}
      role={{title ? {q}img{q} : undefined}}
      aria-label={{title}}
      aria-hidden={{title ? undefined : true}}
      focusable="false"
    >
      {{detailed ? (
        <>
{indent(full, 10)}
        </>
      ) : (
        <>
{indent(simple, 10)}
        </>
      )}}
    </svg>
  ){semi}
}}
'''
        with open(os.path.join(APPS[app], "src", "components", name), "w", encoding="utf-8", newline="\n") as fh:
            fh.write(tsx)
    print("ok", {k: len(v) for k, v in files.items()})

main()
