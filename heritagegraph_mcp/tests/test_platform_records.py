"""Record pages and provenance tiers, as the HeritageGraph site shows them."""

import pytest

from heritagegraph_mcp.platform import provenance_tier, record_page_url

SITE = "https://heritagegraph.xyz"


def test_record_iri_maps_to_its_page():
    iri = "https://cair-nepal.org/heritagegraph/resource/structure/203"
    assert record_page_url(iri, SITE) == f"{SITE}/records/structure/203"
    assert record_page_url(iri, SITE + "/") == f"{SITE}/records/structure/203"


@pytest.mark.parametrize("iri", [
    "https://cair-nepal.org/heritagegraph/Deity",          # a class, not a record
    "https://cair-nepal.org/heritagegraph/resource/structure",  # no key
    "http://www.wikidata.org/entity/Q4700324",
    "",
])
def test_non_records_have_no_page(iri):
    assert record_page_url(iri, SITE) is None


def test_no_site_means_no_links():
    assert record_page_url("https://cair-nepal.org/heritagegraph/resource/deity/1", "") is None


# The same cases as the site's provenance-tier.ts.
@pytest.mark.parametrize("source,tier", [
    (None, None),
    ({"contributor": "wikidata_import", "status": "accepted"}, "imported"),
    ({"contributor": "danam_import", "status": "accepted"}, "imported"),
    ({"contributor": "maya", "status": "pending_review"}, "inReview"),
    ({"contributor": "maya", "status": "pending_revision"}, "inReview"),
    ({"contributor": "maya", "status": "accepted"}, "reviewed"),
    ({"contributor": "maya", "status": "merged"}, "reviewed"),
    ({"contributor": None, "status": "accepted"}, "curated"),
    ({"contributor": None, "status": None}, "curated"),
])
def test_provenance_tier_matches_the_site(source, tier):
    assert provenance_tier(source) == tier


def test_an_import_stays_imported_whatever_its_status():
    """Accepted by the importer is not reviewed by a person."""
    assert provenance_tier({"contributor": "wikidata_import", "status": "accepted"}) == "imported"
