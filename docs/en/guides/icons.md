# Icons

HeritageGraph has its own set of 41 line icons for heritage subjects and common actions. Use them in place of generic icons where they fit.

## The set

Same grid for all: 24px, 1.65 stroke, round caps, `currentColor` (they take the text colour).

- **Heritage subjects:** `temple`, `stupa`, `chaitya`, `heritage-site`, `rest-house`, `mountain`, `place`, `deity`, `person`, `community`, `ritual`, `festival`, `consecration`, `enshrinement`, `dance`, `music`, `food`, `craft`, `manuscript`, `document`, `artifact`, `oral-history`, `language`
- **Knowledge and records:** `ontology`, `graph`, `provenance`, `history`, `custody-transfer`, `production`, `datasets`, `analytics`, `map`, `calendar`
- **Actions and navigation:** `search`, `filter`, `upload`, `download`, `contribute`, `home`, `settings`, `help`

## Where the files are

| What | Where |
|---|---|
| Raw SVGs (both apps) | `heritage_graph_ui/public/icons/*.svg`, `heritage_graph_landing/public/icons/*.svg` |
| React component | `src/components/hg-icon.tsx` in each app (identical) |

```tsx
import { HgIcon } from "@/components/hg-icon";

<HgIcon name="temple" size={20} />                 {/* decorative: hidden from screen readers */}
<HgIcon name="graph" label="Graph view" />          {/* meaningful on its own: gets role="img" */}
```

`name` is typed (`HgIconName`), so a wrong name fails the type check. Always put a visible text label next to an icon, or pass `label`.

## Where they are used

- Curator home category tiles (`components/landing/CategoryGrid.tsx`): icon beside each category and its count.
- Landing Explore page category tabs with counts (`app/explore/page.tsx`); the category-to-icon map is `lib/category-icons.ts`.
- Heritage Museum toolbar: **Graph view** button.

Category mapping: monuments `temple`, festivals `festival`, deities `deity`, people `person`, guthis `community`, rituals `ritual`, objects `artifact`, manuscripts `manuscript`, documents `document`, All `heritage-site`.

## Adding or changing an icon

1. Put the SVG in both `public/icons/` folders (same format as the others: one `<g fill="none" stroke="currentColor" stroke-width="1.65" ...>` group).
2. Add it to the `SHAPES` record and the `HgIconName` union in both `hg-icon.tsx` files (the file is generated from the SVGs; keep the two copies identical).
3. Use it where it helps. Do not use an icon whose meaning is unclear without a label.

## Not done yet

Existing Tabler and lucide icons elsewhere (sidebar, toolbars) were not swapped for this set. Do that screen by screen; the sidebar (`nav-main`, `nav-knowledgebase`) is the next obvious place.
