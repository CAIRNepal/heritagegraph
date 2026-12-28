---
version: 1
slug: "heritage-graph-landing-src-app-page-tsx"
primary_target: "heritage_graph_landing/src/app/page.tsx"
related_targets: ["heritage_graph_landing/src/app/globals.css"]
---

# Landing homepage: the World Heritage Tree

Scope: `heritage_graph_landing` home route. Mode: Persuade/Experience (public visitors meet the graph as a living tree). Inherits the platform theme (ivory and Night Teal grounds, `--ink` silhouettes, crimson for things that act, Jost and Cormorant SemiBold, square corners, hairlines). Spec: the user's plan "World heritage tree homepage cluster slider plan" (2026-12-23), phase 1: tree SVG, slider, list view, deep links, graft chips with placeholder cards. Redesign agreed on Discord.

## Direction contract

THESIS: The homepage is one ink banyan: eleven geographic clusters as equal branches, twelve documented grafts drawn as crimson lines between them. It refuses the hero-plus-card-rails landing; the tree is the first thing a visitor sees and moves through.

OWN-WORLD: Ivory paper (Night Teal at night) ground; tree in `--ink` only, drawn as tapered brush polygons (ink-sketch technique: swelling, tapering strokes, broken outlines, stipple leaves, fine aerial-root strokes, a rough displacement filter); inactive branches at 20% ink, the active branch at full ink. Crimson (`--primary`) appears only on grafts, knots and graft chips: solid 2px for exchange, dashed 6/4 for conquest or enslavement, ring knot inside one branch. Square hairline label plates with live text; one silhouette figure per branch tip.

STORY: A visitor sees the whole tree, searches or picks a branch, glides to it, reads two sentences, follows a graft chip to the branch it joins, and learns that cultures grew into one another.

FIRST VIEWPORT: A compact band with the h1 and the search box on top (search stays the primary action), then a full-width stage: the tree in the left two-thirds, the slide panel (cluster name, own-language names, intro, graft chips, Explore action) in the right third. Prev and Next arrows with twelve named dots under it, "Tour the tree" and "View as list" toggles. On phones: a scrollable branch tab strip, the tree above, the text below.

FORM: seed: none (pinned) — "Use this pdf for details" (the World Heritage Tree plan) plus the supplied banyan reference image; signature interaction: camera glide along the tree to the chosen branch (about 900 ms; cross-fade with reduced motion).

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
