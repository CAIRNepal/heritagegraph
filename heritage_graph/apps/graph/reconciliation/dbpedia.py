"""DBpedia and Wikimedia Commons client for record reconciliation.

Network only: nothing here touches the database, so the importer and the API can
inject a fake in tests. Three lookups:

* ``by_wikidata``  exact: DBpedia's ``owl:sameAs`` to a Wikidata item we already hold.
* ``by_resource``  one DBpedia resource a curator picked, re-read from DBpedia.
* ``search``       fuzzy candidates by label, scored; never applied without a curator.

DBpedia text (abstracts, comments) is CC BY-SA and is never copied into a record.
What is read is the identifier, labels (facts), and the *name* of a Commons image;
the image's licence is then resolved from Commons itself, and an image whose
licence cannot be resolved is not used.
"""

from __future__ import annotations

import html
import logging
import re
import time
import unicodedata
from dataclasses import dataclass, field
from datetime import date
from typing import Any, Iterable
from urllib.parse import unquote

import languages
import requests

logger = logging.getLogger(__name__)

SPARQL_URL = "https://dbpedia.org/sparql"
COMMONS_API = "https://commons.wikimedia.org/w/api.php"
RESOURCE_PREFIX = "http://dbpedia.org/resource/"
WIKIDATA_PREFIX = "http://www.wikidata.org/entity/"
HEADERS = {
    "User-Agent": "HeritageGraph-reconciler/1.0 (https://github.com/CAIRNepal/heritagegraph)",
    "Accept": "application/sparql-results+json",
}

RESOURCE_RE = re.compile(r"^http://dbpedia\.org/resource/[^\s<>\"{}|\\^`]{1,300}$")
QID_RE = re.compile(r"^Q[1-9][0-9]{0,12}$")
COMMONS_FILE_RE = re.compile(
    r"^https?://commons\.wikimedia\.org/wiki/Special:FilePath/(?P<name>[^?]+)(\?.*)?$"
)
TRANSIENT_STATUS = {429, 502, 503, 504}
# Labels are kept in registered languages (tools/languages.yaml) and in their
# own script; DBpedia tags labels with plain ISO codes, as Wikidata does.
LABEL_LANGS = tuple(c for c in languages.wikidata_codes() if c != "mul")
_LABEL_LANG_FILTER = ",".join(f'"{c}"' for c in LABEL_LANGS)
# Nepal's bounding box, for candidates that carry coordinates but no country.
NEPAL_LAT = (26.3, 30.5)
NEPAL_LON = (80.0, 88.3)
NEPAL_RESOURCE = RESOURCE_PREFIX + "Nepal"

_RDFS_LABEL = "http://www.w3.org/2000/01/rdf-schema#label"
_OWL_SAMEAS = "http://www.w3.org/2002/07/owl#sameAs"
_DBO = "http://dbpedia.org/ontology/"
_FOAF_DEPICTION = "http://xmlns.com/foaf/0.1/depiction"
_FOAF_TOPIC = "http://xmlns.com/foaf/0.1/isPrimaryTopicOf"
_GEO = "http://www.w3.org/2003/01/geo/wgs84_pos#"


@dataclass
class DbpediaMatch:
    """What DBpedia holds about one resource, reduced to what a record can use."""

    resource: str
    wikidata: str = ""
    label: str = ""
    labels: dict[str, str] = field(default_factory=dict)  # Devanagari ne/new only
    image_file: str = (
        ""  # a Wikimedia Commons file name, e.g. "Pashupatinath Temple-2020.jpg"
    )


class DbpediaUnavailable(Exception):
    """DBpedia or Commons could not be reached (down, rate-limited, timed out).

    Callers report it and carry on or stop; it never means "no match".
    """


def _retry_after(resp: requests.Response) -> float:
    try:
        return float(resp.headers.get("Retry-After", 2))
    except (TypeError, ValueError):
        return 2.0


def wikipedia_url(resource: str) -> str:
    """The English Wikipedia article behind an English DBpedia resource."""
    if not resource.startswith(RESOURCE_PREFIX):
        return ""
    return "https://en.wikipedia.org/wiki/" + resource[len(RESOURCE_PREFIX) :]


def _val(row: dict, key: str) -> str:
    return (row.get(key) or {}).get("value", "")


def commons_file_from_url(url: str) -> str:
    """The Commons file name in a DBpedia thumbnail/depiction URL, or ``""``.

    Only Commons-hosted images qualify: a file local to one Wikipedia can be
    fair-use, and Commons carries a machine-readable licence for every file.
    """
    m = COMMONS_FILE_RE.match(url or "")
    return unquote(m.group("name")).replace("_", " ") if m else ""


def normalise(text: str) -> str:
    """Case- and diacritic-insensitive form, for comparing labels."""
    decomposed = unicodedata.normalize("NFKD", text or "")
    stripped = "".join(c for c in decomposed if not unicodedata.combining(c))
    return re.sub(r"[^\w]+", " ", stripped.casefold()).strip()


def _strip_html(value: str) -> str:
    return html.unescape(re.sub(r"<[^>]+>", "", value or "")).strip()


def _in_nepal(lat: str, lon: str) -> bool:
    try:
        la, lo = float(lat), float(lon)
    except (TypeError, ValueError):
        return False
    return NEPAL_LAT[0] <= la <= NEPAL_LAT[1] and NEPAL_LON[0] <= lo <= NEPAL_LON[1]


class DbpediaClient:
    """Thin, polite client: a timeout on every call, a pause between batches."""

    def __init__(
        self,
        session: requests.Session | None = None,
        *,
        timeout: int = 60,
        pause: float = 0.3,
    ):
        self.session = session or requests.Session()
        self.timeout = timeout
        self.pause = pause

    # -- transport -----------------------------------------------------------

    def _get(self, url: str, params: dict[str, Any]) -> dict:
        """GET JSON, retrying briefly on transient errors, else ``DbpediaUnavailable``.

        DBpedia's public endpoint goes down for maintenance with ``Retry-After`` in
        the hundreds of seconds; waiting that long inside a request is wrong, so
        the wait is capped and the failure is reported instead.
        """
        last = "no response"
        for attempt in range(3):
            try:
                resp = self.session.get(
                    url, params=params, headers=HEADERS, timeout=self.timeout
                )
            except requests.RequestException as exc:
                last = type(exc).__name__
                time.sleep(min(2 * (attempt + 1), 6))
                continue
            if resp.status_code in TRANSIENT_STATUS:
                last = f"HTTP {resp.status_code}"
                time.sleep(min(_retry_after(resp), 6) if attempt < 2 else 0)
                continue
            try:
                resp.raise_for_status()
                return resp.json()
            except (requests.RequestException, ValueError) as exc:
                raise DbpediaUnavailable(f"{url}: {type(exc).__name__}") from exc
        raise DbpediaUnavailable(f"{url}: {last}")

    def sparql(self, query: str) -> list[dict]:
        data = self._get(
            SPARQL_URL, {"query": query, "format": "application/sparql-results+json"}
        )
        return data.get("results", {}).get("bindings", [])

    # -- exact lookups -------------------------------------------------------

    def lookup_wikidata(
        self, qids: Iterable[str]
    ) -> tuple[dict[str, DbpediaMatch], set[str]]:
        """``({QID: match}, {ambiguous QIDs})`` for items declared ``owl:sameAs``.

        An item with more than one DBpedia resource goes in the second set and
        gets no match: a guess between two resources is how a wrong link gets
        written.
        """
        wanted = sorted({q for q in qids if QID_RE.match(q)})
        found: dict[str, DbpediaMatch] = {}
        ambiguous: set[str] = set()
        for i in range(0, len(wanted), 40):
            batch = wanted[i : i + 40]
            values = " ".join(f"<{WIKIDATA_PREFIX}{q}>" for q in batch)
            rows = self.sparql(
                f"""
SELECT ?wd ?s ?label ?thumb ?dep WHERE {{
  VALUES ?wd {{ {values} }}
  ?s <{_OWL_SAMEAS}> ?wd .
  FILTER(STRSTARTS(STR(?s), "{RESOURCE_PREFIX}"))
  OPTIONAL {{ ?s <{_RDFS_LABEL}> ?label FILTER(LANG(?label) IN ({_LABEL_LANG_FILTER})) }}
  OPTIONAL {{ ?s <{_DBO}thumbnail> ?thumb }}
  OPTIONAL {{ ?s <{_FOAF_DEPICTION}> ?dep }}
}} LIMIT 4000"""
            )
            by_qid: dict[str, dict[str, list[dict]]] = {}
            for row in rows:
                qid = _val(row, "wd").removeprefix(WIKIDATA_PREFIX)
                by_qid.setdefault(qid, {}).setdefault(_val(row, "s"), []).append(row)
            for qid, resources in by_qid.items():
                if len(resources) != 1:
                    ambiguous.add(qid)
                    continue
                ((resource, rs),) = resources.items()
                found[qid] = _match_from_rows(resource, rs, qid)
            time.sleep(self.pause)
        return found, ambiguous

    def by_resource(self, resource: str) -> DbpediaMatch | None:
        """One resource re-read from DBpedia, or ``None`` if it is no article."""
        if not RESOURCE_RE.match(resource or ""):
            raise ValueError("Not a DBpedia resource IRI.")
        rows = self.sparql(
            f"""
SELECT ?label ?thumb ?dep ?wd WHERE {{
  <{resource}> <{_FOAF_TOPIC}> ?page .
  OPTIONAL {{ <{resource}> <{_RDFS_LABEL}> ?label
    FILTER(LANG(?label) IN ({_LABEL_LANG_FILTER})) }}
  OPTIONAL {{ <{resource}> <{_DBO}thumbnail> ?thumb }}
  OPTIONAL {{ <{resource}> <{_FOAF_DEPICTION}> ?dep }}
  OPTIONAL {{ <{resource}> <{_OWL_SAMEAS}> ?wd
    FILTER(STRSTARTS(STR(?wd), "{WIKIDATA_PREFIX}")) }}
}} LIMIT 200"""
        )
        if not rows:
            return None
        qids = {
            _val(r, "wd").removeprefix(WIKIDATA_PREFIX) for r in rows if _val(r, "wd")
        }
        return _match_from_rows(
            resource, rows, next(iter(sorted(qids)), "") if len(qids) == 1 else ""
        )

    # -- fuzzy candidates ----------------------------------------------------

    def search(self, label: str, *, limit: int = 6) -> list[dict[str, Any]]:
        """Candidates by label: authority, iri, label, description, score, thumbnail.

        Scores never exceed 0.9: a label is not an identity, so a name match is a
        suggestion for a curator, not a link.
        """
        words = re.sub(r"[^\w\s-]", " ", label or "", flags=re.UNICODE)
        words = re.sub(r"\s+", " ", words).strip()
        if len(words) < 3:
            return []
        rows = self.sparql(
            f"""
SELECT DISTINCT ?s ?label ?country ?lat ?lon ?comment ?thumb WHERE {{
  ?s <{_RDFS_LABEL}> ?label .
  ?label bif:contains '"{words}"' .
  FILTER(LANG(?label) = "en")
  FILTER(STRSTARTS(STR(?s), "{RESOURCE_PREFIX}"))
  FILTER(!STRSTARTS(STR(?s), "{RESOURCE_PREFIX}Category:"))
  ?s <{_FOAF_TOPIC}> ?page .
  OPTIONAL {{ ?s <{_DBO}country> ?country }}
  OPTIONAL {{ ?s <{_GEO}lat> ?lat . ?s <{_GEO}long> ?lon }}
  OPTIONAL {{ ?s <{_DBO}comment> ?comment FILTER(LANG(?comment) = "en") }}
  OPTIONAL {{ ?s <{_DBO}thumbnail> ?thumb }}
}} LIMIT 40"""
        )
        want = normalise(words)
        best: dict[str, dict[str, Any]] = {}
        for row in rows:
            iri = _val(row, "s")
            if not RESOURCE_RE.match(iri):
                continue
            lbl = _val(row, "label")
            have = normalise(lbl)
            score = (
                0.6 if have == want else 0.35 if want in have or have in want else 0.2
            )
            if _val(row, "country") == NEPAL_RESOURCE or _in_nepal(
                _val(row, "lat"), _val(row, "lon")
            ):
                score += 0.3
            score = round(min(score, 0.9), 2)
            candidate = {
                "authority": "dbpedia",
                "iri": iri,
                "label": lbl,
                "description": _val(row, "comment")[:200],
                "score": score,
                "thumbnail": _val(row, "thumb"),
            }
            current = best.get(iri)
            if current is None:
                best[iri] = candidate
                continue
            # OPTIONALs multiply rows: keep the best score, but fill a blank
            # description or thumbnail from any other row for the same resource.
            keep, other = (
                (candidate, current)
                if score > current["score"]
                else (current, candidate)
            )
            for key in ("description", "thumbnail"):
                keep[key] = keep[key] or other[key]
            best[iri] = keep
        ranked = sorted(best.values(), key=lambda c: (-c["score"], c["label"]))
        return ranked[:limit]

    # -- Commons -------------------------------------------------------------

    def commons_media(self, files: Iterable[str]) -> dict[str, dict[str, str]]:
        """Licence-checked image entries, keyed by Commons file name.

        The shape matches ``MetaData.media`` and the Wikidata importer. A file
        with no stated licence, or marked non-free, is left out.
        """
        names = sorted({f for f in files if f})
        retrieved = date.today().isoformat()
        out: dict[str, dict[str, str]] = {}
        for i in range(0, len(names), 40):
            data = self._get(
                COMMONS_API,
                {
                    "action": "query",
                    "titles": "|".join(f"File:{n}" for n in names[i : i + 40]),
                    "prop": "imageinfo",
                    "iiprop": "url|extmetadata",
                    "iiurlwidth": 1600,
                    "format": "json",
                },
            )
            for page in data.get("query", {}).get("pages", {}).values():
                info = (page.get("imageinfo") or [None])[0]
                if not info:
                    continue
                meta = info.get("extmetadata", {})
                licence = _strip_html(meta.get("LicenseShortName", {}).get("value", ""))
                if (
                    not licence
                    or _strip_html(meta.get("NonFree", {}).get("value", "")).lower()
                    == "true"
                ):
                    continue
                name = page["title"].removeprefix("File:")
                out[name] = {
                    "url": (info.get("thumburl") or info.get("url") or "").split("?")[
                        0
                    ],
                    "file": name,
                    "descriptionUrl": info.get("descriptionurl", ""),
                    "license": licence,
                    "licenseUrl": _strip_html(
                        meta.get("LicenseUrl", {}).get("value", "")
                    ),
                    "artist": _strip_html(meta.get("Artist", {}).get("value", ""))[
                        :300
                    ],
                    "source": "Wikimedia Commons",
                    "retrieved": retrieved,
                }
            time.sleep(self.pause)
        return out


def _match_from_rows(resource: str, rows: list[dict], qid: str) -> DbpediaMatch:
    labels: dict[str, str] = {}
    label = ""
    image = ""
    for row in rows:
        lbl = row.get("label")
        if lbl:
            lang = lbl.get("xml:lang", "")
            text = lbl.get("value", "").strip()
            if lang == "en" and not label:
                label = text
            elif (
                lang != "en"
                and languages.from_wikidata(lang)
                and languages.script_matches(lang, text)
            ):
                labels.setdefault(languages.from_wikidata(lang), text)
        if not image:
            image = commons_file_from_url(_val(row, "thumb")) or commons_file_from_url(
                _val(row, "dep")
            )
    return DbpediaMatch(
        resource=resource, wikidata=qid, label=label, labels=labels, image_file=image
    )
