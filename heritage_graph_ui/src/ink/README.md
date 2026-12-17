# Ink silhouettes

A figure starts as a faint wash and fills with ink as the visitor moves the cursor over it or scrolls past it. The ink is the cursor's visit: leaving a figure dries it away, and only one figure holds ink at a time. One `InkStage` per page section owns one canvas, so there is one WebGL2 context.

| File | Role |
| --- | --- |
| `math.ts`, `fill-tracker.ts`, `input.ts` | Pure logic (scroll progress, coverage, pointer sampling). Unit-tested in `ink.test.ts`. |
| `figures.ts` | Silhouette geometry (`mask`, `detail`, `seeds`). No copy. |
| `shaders.ts`, `gl-renderer.ts` | The three passes: drop, bleed, composite. |
| `canvas2d-renderer.ts` | Same `InkRenderer` interface, no bleed. Used when WebGL2 is missing or `?inkRenderer=canvas2d`. |
| `engine.ts` | Loop, input, per-figure state, idle drops, context-loss recovery. |
| `InkStage.tsx`, `InkFigure.tsx`, `InkMist.tsx` | React wrapper, the figure (decorative, no link), parallax ridgelines. |
| `graph.ts`, `graph-field.ts`, `InkGraph.tsx` | The thread field (`<InkStage graph>`): about 110 gold-threaded ink nodes on a desktop hero, drifting left to right on their own 2D canvas under the ink canvas. Nodes run away from the pointer (`repelTarget`: a bubble of about 110 px, pushed out to 190 px) and glide back when it leaves; the threads follow, so they stretch around it, and the drift slows. Decorative and `aria-hidden`: no content, no focus. Threads stay faintly present (20%) behind `data-ink-quiet` copy. One still frame with reduced motion, and no flight. Tested in `graph.test.ts`. |

## Behaviour

- States: dormant, filling, complete (85% coverage, settles in 0.8 s, dispatches `ink:complete` on the stage), revealed.
- Leaving clears: when the mouse leaves a figure that carries ink, its ink dries away (touch is exempt: there is no hover, and scroll drives the fill). Coming back and drawing again returns it.
- One figure at a time: once the cursor has inked 6% of a figure (`TAKEOVER_AT`), every other inked figure dries away over 1.6 s (`stepFade`), in blotches along the paper fibre (`uFade` in the composite pass). Its ink is then wiped, its scroll fill is muted, and it is a blank wash again until the cursor draws it. Drawing a figure that is still drying brings it back in 0.5 s. Idle drops obey the same rule, so with no input the two figures take turns.
- Cursor ink stays; scroll ink recedes on scroll back. Visible ink is the maximum of the two.
- The loop stops when the stage is off screen, the tab is hidden, or nothing has changed for about 2 s.
- The cursor leaves no mark of its own: ink appears only as drops on the figures, so nothing is drawn behind the hero copy.
- Reduced motion: no engine is loaded; the SVG shows each figure solid.
- The engine is a separate chunk, loaded in an idle callback after first paint.

## Adding a figure

1. Add a `FigureGeometry` to `figures.ts` in one fixed `viewBox`. Closed subpaths, all wound the same way (the test checks this), mask under 15 KB.
2. Place `<InkFigure id="..." alt label href />` inside an `InkStage`. Alt text describes the object and its cultural context. Have a heritage specialist review any new art.

## Rules

- No colour outside the tokens: ink is `--ink` (ivory on the dark ground), greys are `--ink-wash-*`.
- Every effect needs a reduced-motion path; nothing may need the effect to be read or reached.
- The landing copy is the source. After editing, `cp heritage_graph_landing/src/ink/* heritage_graph_ui/src/ink/`.
