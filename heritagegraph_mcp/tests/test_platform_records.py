"""Record pages and provenance tiers, as the HeritageGraph site shows them."""

import httpx
import pytest

from heritagegraph_mcp.platform import RecordSources, provenance_tier, record_page_url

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


# --- RecordSources against a mocked platform -------------------------------

TEMPLE = "https://cair-nepal.org/heritagegraph/resource/structure/203"
WIKIDATA_SOURCE = {"name": "Wikidata", "citation": "Wikidata Q4700324", "contributor": "wikidata_import",
                   "status": "accepted"}


def _platform(calls, fail=False):
    def handler(request):
        calls.append(str(request.url))
        if fail:
            return httpx.Response(503, text="down")
        return httpx.Response(200, json={"nodes": [{"id": TEMPLE, "recordSource": WIKIDATA_SOURCE},
                                                   {"id": "urn:no-source", "recordSource": None}]})
    return httpx.MockTransport(handler)


def test_sources_are_read_from_the_graph_api():
    calls = []
    rs = RecordSources("https://api.example.org/", transport=_platform(calls))
    assert rs.source(TEMPLE) == WIKIDATA_SOURCE
    assert rs.source("urn:no-source") is None
    assert len(calls) == 1
    assert calls[0].startswith("https://api.example.org/api/v1/cidoc/kg/graph/")
    assert "scope=reviewed" in calls[0]


def test_sources_are_cached_until_they_expire(monkeypatch):
    calls = []
    rs = RecordSources("https://api.example.org", ttl_s=60, transport=_platform(calls))
    rs.source(TEMPLE)
    rs.source(TEMPLE)
    assert len(calls) == 1
    import heritagegraph_mcp.platform as plat
    real = plat.time.monotonic
    monkeypatch.setattr(plat.time, "monotonic", lambda: real() + 120)
    rs.source(TEMPLE)
    assert len(calls) == 2


def test_a_failing_platform_keeps_the_last_good_copy(monkeypatch):
    calls = []
    rs = RecordSources("https://api.example.org", ttl_s=60, transport=_platform(calls))
    assert rs.source(TEMPLE) == WIKIDATA_SOURCE
    rs._client = httpx.Client(transport=_platform(calls, fail=True))
    import heritagegraph_mcp.platform as plat
    real = plat.time.monotonic
    monkeypatch.setattr(plat.time, "monotonic", lambda: real() + 120)
    assert rs.source(TEMPLE) == WIKIDATA_SOURCE
    assert rs.error and "503" in rs.error


def test_no_platform_url_means_no_lookups():
    calls = []
    rs = RecordSources("", transport=_platform(calls))
    assert rs.source(TEMPLE) is None and not calls


def test_count_loads_the_sources_first():
    calls = []
    rs = RecordSources("https://api.example.org", transport=_platform(calls))
    assert rs.count() == 2 and len(calls) == 1
    assert rs.count() == 2 and len(calls) == 1
    assert RecordSources("", transport=_platform(calls)).count() == 0 and len(calls) == 1


def test_record_sources_are_fetched_in_the_background_at_start(monkeypatch):
    from heritagegraph_mcp import server

    calls = []
    st = server.state()
    monkeypatch.setattr(st, "records", RecordSources("https://api.example.org", transport=_platform(calls)))
    t = server.warm_record_sources(st)
    t.join(5)
    assert len(calls) == 1 and len(st.records) == 2


def test_nothing_is_fetched_without_a_platform(monkeypatch):
    from heritagegraph_mcp import server

    st = server.state()
    monkeypatch.setattr(st, "records", RecordSources(""))
    assert server.warm_record_sources(st) is None
