# 012. Case files

A case file lets a reader weigh how well a historical event is known. It has three stages: explore the event, compare who is telling it, and assess each claim. It never asks the reader to name a culprit.

## Decisions

1. **Claims stay out of the knowledge graph.** An accepted assertion with a value is projected into `graph/public` as a fact (`rdf_signals.py`). Case claims contradict each other, so they live in `heritage_graph/apps/cases/content/<slug>.yaml`. Assertion visibility and the ontology are unchanged.
2. **Every claim is cited.** `apps/cases/loader.py` rejects a claim, person, step or conclusion without a known source and a page. `agreed` needs two sources and none against; `contested` needs one on each side.
3. **Second-hand sources say so.** A source has `access: direct` or `access: reported` with `via`, and the page shows which.
4. **A person signs off.** `status: in_review` is visible to reviewers and staff only; everyone else gets a 404. `status: published` requires `review.reviewed_by` and `review.reviewed_on`.
5. **No AI in the page**, and no shared engine until a second case shows what is reusable.

6. **One claim at a time.** The assess stage shows a single claim, its accounts split into for and against, and three choices that each say what they mean. The editors' view appears after a choice. The full claim list and the conclusion are always reachable, so nobody has to weigh every claim to finish.
7. **Sources stay one press away.** Author names and "2 sources" open the citation, its caveats and its link in a popover. A second-hand source still says so on the page itself.

## Choosing a case

Pick events where nobody involved is alive. A case about living people needs a historian and a sensitivity review first.

## Files

- API: `GET /api/v1/cases/`, `GET /api/v1/cases/<slug>/` (`heritage_graph/apps/cases/`)
- Pages: `/cases`, `/cases/<slug>` (`heritage_graph_ui/src/components/cases/`)
- Tests: `apps/cases/tests.py`, `src/components/cases/__tests__/`

## Publishing a case

1. A historian checks each claim against the cited page.
2. Set `status: published` and fill in `review`.
3. Run `python manage.py test apps.cases`.
4. Add `/cases` to `site-nav.tsx`, `site-chrome.tsx` and `command-menu.tsx` when the first case is published.
