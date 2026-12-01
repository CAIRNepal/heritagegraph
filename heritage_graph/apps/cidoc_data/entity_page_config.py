"""Constants for the public entity page (spec: GitHub issue #121).

Every tunable lives here so the page assembler, the related action and the
frontend contract agree on one number.
"""

from __future__ import annotations

#: Items a carousel returns in the page payload (the rest sit behind "See all").
CAROUSEL_PREVIEW_SIZE = 10

#: Page size of the paginated "See all" list for one section.
SEE_ALL_PAGE_SIZE = 24

#: Languages shown as alternate names in the page header.
ALTERNATE_NAME_LANGS = ("en", "ne")

#: Signals shown next to the title: (signal key, model attribute / registry slot).
SIGNAL_FIELDS = (
    ("vitality", "existence_status"),
    ("condition", "condition"),
)

#: Viewer clearance a section may require (``SectionSpec.min_tier``), lowest first.
SECTION_TIERS = ("public", "authenticated", "staff")

#: Response headers that keep one viewer's page away from another viewer.
PAGE_VARY_HEADERS = ("Authorization", "Cookie")
