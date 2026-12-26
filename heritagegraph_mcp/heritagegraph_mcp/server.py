"""HeritageGraph MCP server.

Exposes the HeritageGraph knowledge graph (living heritage of the Kathmandu
Valley; ontology at https://cair-nepal.org/heritagegraph/) to MCP clients:

  hg_ask              natural-language question -> answer (+ the SPARQL used)
  hg_generate_sparql  natural-language question -> validated SPARQL, not run
  hg_qa_list/qa_run   browse / run predefined queries (CQs, packs, learned)
  hg_sparql           run caller-written read-only SPARQL (guarded)
  hg_search           find entities by name (any language)
  hg_describe         everything the graph says about one entity
  hg_ontology         browse the ontology (classes, properties, SHACL usage)
  hg_learned_queries  review generated queries waiting for approval
  hg_save_query       curator: add / approve a query in the library
  hg_status           backend, ontology version, LLM, rate-limit settings

Run:  python -m heritagegraph_mcp            (stdio, for local clients)
      MCP_TRANSPORT=streamable-http python -m heritagegraph_mcp   (hosted)
"""


import functools
import hmac
import inspect
import logging
import re
import time
from typing import Any, Dict, List, Optional

import anyio
from mcp.server.fastmcp import Context, FastMCP
from mcp.server.transport_security import TransportSecuritySettings

from . import __version__
from .config import settings
from .kg import KGError, make_backend, withheld_note
from .learned import LearnedStore, register_one
from .llm import make_llm
from .logs import log_call
from .metrics import METRICS, outcome_of
from .nlq import NLQueryEngine, simplify_rows
from .ontology import OntologyIndex, compact
from .platform import (
    TIER_LABELS,
    PlatformAPI,
    PlatformError,
    RecordSources,
    provenance_tier,
    record_iri,
    record_page_url,
)
from .qa_queries import build_registry
from .ratelimit import DailyBudget, InflightTracker, TokenBucketLimiter, caller_key
from .sparql_guard import QueryRejected, SparqlGuard

log = logging.getLogger("heritagegraph_mcp")
SERVER_NAME = "org.cair-nepal/heritagegraph"
SERVER_VERSION = __version__

S = settings()
PLATFORM_VOCABULARY = "https://cair-nepal.org/heritagegraph/platform-vocabulary"

INSTRUCTIONS = """HeritageGraph: a knowledge graph of the living cultural heritage of Nepal's
Kathmandu Valley (temples and other structures, rituals and festivals, deities, Guthi
trusts, the Kumari institution, contested historical claims), modelled on CIDOC-CRM.
Start with hg_ask for any question in plain language; it reuses a predefined query when one
fits and otherwise writes a new SPARQL query from the ontology. Every answer includes the
SPARQL it ran. Use hg_search / hg_describe to inspect specific entities, hg_ontology to see
what the model can express, and hg_sparql for hand-written queries."""

def transport_security(s) -> Optional[TransportSecuritySettings]:
    """Host/Origin checks for the MCP endpoint, from MCP_ALLOWED_HOSTS / _ORIGINS.

    None leaves the SDK default: localhost only when bound to localhost, no
    check when bound to 0.0.0.0, which is how the container runs."""
    if not s.allowed_hosts:
        return None
    return TransportSecuritySettings(enable_dns_rebinding_protection=True,
                                     allowed_hosts=list(s.allowed_hosts),
                                     allowed_origins=list(s.allowed_origins))


PLATFORM_INSTRUCTIONS = """HeritageGraph: the public knowledge graph of the HeritageGraph platform
(CAIR-Nepal), about cultural heritage in Nepal. It holds {contents}.
Most records were imported from Wikidata and have not yet been reviewed by a person; each
answer says which, under "records" and "provenance_note", and links every record to its page
on the site. Say so when you rely on unreviewed records, and cite the record pages.
Start with hg_ask for any question in plain language; it reuses a predefined query when one
fits and otherwise writes a new SPARQL query. Every answer includes the SPARQL it ran. Use
hg_search / hg_describe to inspect specific entities, hg_qa_list to see the predefined
questions, and hg_sparql for hand-written queries (they read the published graph only)."""

# Plain names for the classes a graph profile counts.
_CLASS_NAMES = {
    "ArchitecturalStructure": "temples and other structures", "E53_Place": "places",
    "Festival": "festivals", "Deity": "deities", "ReligiousTradition": "religious traditions",
    "E21_Person": "people",
}


def build_instructions(s) -> str:
    """The demo text for the bundled data; for a profiled graph (the platform),
    a description of what that graph actually holds."""
    import json
    import re
    if not s.graph_profile or s.graph_profile.lower() == "none":
        return INSTRUCTIONS
    try:
        with open(s.graph_profile, encoding="utf-8") as f:
            classes = json.load(f).get("classes") or {}
    except (OSError, ValueError):
        return INSTRUCTIONS
    parts = []
    for iri, n in sorted(classes.items(), key=lambda kv: -kv[1]):
        local = re.split(r"[/#]", iri)[-1]
        name = _CLASS_NAMES.get(local) or re.sub(r"(?<!^)(?=[A-Z])", " ", local).lower()
        parts.append(f"{name} ({n})")
    if not parts:
        return INSTRUCTIONS
    contents = ", ".join(parts[:-1]) + (" and " if len(parts) > 1 else "") + parts[-1]
    return PLATFORM_INSTRUCTIONS.format(contents=contents)


mcp = FastMCP("heritagegraph", instructions=build_instructions(S), host=S.host, port=S.port,
              transport_security=transport_security(S))


# --------------------------------------------------------------------------- #
# state
# --------------------------------------------------------------------------- #

class State:
    def __init__(self) -> None:
        self.ontology = OntologyIndex(S.ontology_files, S.shapes_file)
        if S.graph_profile and S.graph_profile.lower() != "none":
            try:
                self.ontology.load_profile(S.graph_profile)
            except OSError as e:
                log.warning("graph profile not loaded (%s): %s", S.graph_profile, e)
        self.registry = build_registry(S.cq_file, S.query_packs)
        self.platform = PlatformAPI(S.platform_api_url)
        self.store = LearnedStore(S.learned_store)
        self.store.register_approved(self.registry)
        deprecated = {i: self.ontology.terms[i].replaced_by for i in self.ontology.deprecated}
        self.guard = SparqlGuard(self.ontology.vocabulary, S.checked_namespaces,
                                 S.instance_prefixes, S.max_query_chars, deprecated,
                                 forbid_dataset=bool(S.default_graph))
        self.kg = make_backend(S)
        self.records = RecordSources(S.platform_api_url, S.record_sources_ttl_s, S.sparql_timeout_s)
        self.budget = DailyBudget(S.rl_llm_daily)
        self.limiter = TokenBucketLimiter(
            {"read": S.rl_read, "sparql": S.rl_sparql, "nl": S.rl_nl, "curate": S.rl_sparql},
            S.rl_window_s, S.rl_max_keys)
        self.inflight = InflightTracker(S.rl_inflight_per_caller)
        self.engine = NLQueryEngine(S, self.ontology, self.registry, self.guard, self.kg,
                                    self.budget, self.store)
        # Non-sampling providers are stateless: build once.
        self.llm = None
        self.llm_error: Optional[str] = None
        if S.llm_provider != "sampling":
            try:
                self.llm = make_llm(S)
            except ValueError as e:
                # A missing key or model must not stop the server: it still
                # answers with predefined queries, and hg_status says why.
                self.llm_error = str(e)
                log.warning("LLM disabled: %s", e)


_STATE: Optional[State] = None


def state() -> State:
    global _STATE
    if _STATE is None:
        _STATE = State()
    return _STATE


# --------------------------------------------------------------------------- #
# request context: identity, auth, rate limits
# --------------------------------------------------------------------------- #

def _headers(ctx: Optional[Context]) -> Dict[str, str]:
    try:
        req = ctx.request_context.request  # type: ignore[union-attr]
        return {k.lower(): v for k, v in req.headers.items()} if req is not None else {}
    except Exception:
        return {}


def _peer(ctx: Optional[Context]) -> Optional[str]:
    try:
        req = ctx.request_context.request  # type: ignore[union-attr]
        return req.client.host if req is not None and req.client else None
    except Exception:
        return None


def _bearer(ctx: Optional[Context]) -> str:
    a = _headers(ctx).get("authorization", "")
    return a[7:].strip() if a.lower().startswith("bearer ") else ""


def _key_ok(token: str, keys) -> bool:
    return bool(token) and any(hmac.compare_digest(token, k) for k in keys)


def _all_keys() -> List[str]:
    return list(S.api_keys) + list(S.admin_keys)


def _err(status: int, detail: str, **extra: Any) -> Dict[str, Any]:
    return {"error": True, "status_code": status, "detail": detail, **extra}


# Contributor addresses are recorded in provenance; they never leave through a tool.
_EMAIL = re.compile(r"(?:mailto:)?[A-Za-z0-9._%+-]+(?:@|%40)[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}")


def redact_emails(value: Any) -> Any:
    if isinstance(value, str):
        return _EMAIL.sub("[email removed]", value) if "@" in value or "%40" in value else value
    if isinstance(value, dict):
        return {redact_emails(k): redact_emails(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [redact_emails(v) for v in value]
    return value


def guarded(bucket: str, cost: float = 1.0, admin: bool = False):
    """Auth + per-caller rate limit + in-flight cap around an async tool.
    The tool must take `ctx: Context` (FastMCP injects it)."""

    def deco(fn):
        @functools.wraps(fn)
        async def wrapper(*args, **kwargs):
            started = time.monotonic()
            result = redact_emails(await checked(*args, **kwargs))
            elapsed, outcome = time.monotonic() - started, outcome_of(result)
            METRICS.record(fn.__name__, outcome, elapsed)
            ctx = kwargs.get("ctx")
            log_call(fn.__name__, outcome, elapsed,
                     caller_key(_headers(ctx), _peer(ctx), S.trusted_proxies, keys=_all_keys()))
            return result

        async def checked(*args, **kwargs):
            ctx: Optional[Context] = kwargs.get("ctx")
            remote = S.is_remote and _headers(ctx) != {}
            if remote:
                tok = _bearer(ctx)
                if S.api_keys and not (_key_ok(tok, S.api_keys) or _key_ok(tok, S.admin_keys)):
                    return _err(401, "Missing or invalid API key (Authorization: Bearer <key>).")
                if admin and not _key_ok(tok, S.admin_keys):
                    return _err(403, "This tool needs a curator (admin) key.")
            sess = str(id(ctx.session)) if ctx is not None else None
            who = caller_key(_headers(ctx), _peer(ctx), S.trusted_proxies, sess if remote else None, _all_keys())
            exempt = who == "local" and S.rl_exempt_local
            if S.rl_enabled and not exempt:
                d = state().limiter.check(who, bucket, cost)
                if not d.allowed:
                    return d.as_error()
                if not state().inflight.acquire(who):
                    return _err(429, f"Too many concurrent calls (max {S.rl_inflight_per_caller}).")
                try:
                    return await fn(*args, **kwargs)
                finally:
                    state().inflight.release(who)
            return await fn(*args, **kwargs)

        wrapper.__signature__ = inspect.signature(fn)  # keep FastMCP's schema + ctx injection
        return wrapper

    return deco


def _limit(limit: Optional[int]) -> int:
    if not limit or limit <= 0:
        return S.default_limit
    return min(int(limit), S.max_limit)


def _llm_for(ctx: Optional[Context]):
    if S.llm_provider == "sampling":
        if ctx is None:
            return None
        return make_llm(S, ctx.session, ctx.request_id)
    return state().llm


async def _run(sparql: str, limit: int, offset: int = 0, forms=("SELECT", "ASK", "CONSTRUCT", "DESCRIBE")):
    st = state()
    try:
        q, res = await st.engine.run(sparql, limit, offset, forms)
    except QueryRejected as e:
        return _err(400, str(e), hints=e.hints)
    except KGError as e:
        return _err(502, str(e))
    out: Dict[str, Any] = {"sparql": q, "form": res["form"]}
    if res.get("withheld"):
        out["withheld"] = {**res["withheld"], "note": withheld_note(res["withheld"])}
    if res["form"] == "ASK":
        out["boolean"] = res["boolean"]
    elif res["form"] == "SELECT":
        labels = await st.engine.labels_for(res)
        rows = simplify_rows(res, labels)
        out.update(vars=res["vars"], row_count=len(rows), rows=rows,
                   page={"limit": limit, "offset": offset,
                         "next_offset": offset + limit if len(rows) >= limit else None})
        await anyio.to_thread.run_sync(annotate_records, out)
    else:
        tr = res["triples"][:limit]
        out.update(triple_count=len(res["triples"]),
                   triples=[[t.get("value") for t in triple] for triple in tr])
    return out


# --------------------------------------------------------------------------- #
# tools
# --------------------------------------------------------------------------- #

@mcp.tool()
@guarded("nl")
async def hg_ask(question: str, limit: int = 0, allow_generation: bool = True,
                 summarize: bool = True, ctx: Context = None) -> Dict[str, Any]:
    """Answer a natural-language question about Nepal's living heritage from the knowledge graph.

    Uses a predefined query when one truly answers the question; otherwise writes a new SPARQL
    query grounded in the HeritageGraph ontology (validated, run, and repaired if it fails).
    Returns the answer, the rows, the SPARQL that ran and its source (canned:<id> or generated).
    Any language works for names; Nepali labels are matched too.

    Args:
        question: the question, e.g. "Which Guthi manages the Taleju temple?"
        limit: max rows (default server setting)
        allow_generation: False = only predefined queries
        summarize: False = return rows without an LLM-written answer
    """
    if not question or len(question) > 1000:
        return _err(400, "Question must be 1-1000 characters.")
    st = state()
    llm = _llm_for(ctx)
    out = await st.engine.ask(question.strip(), llm, _limit(limit), allow_generation, summarize)
    if not out.get("ok") and not out.get("sparql"):
        # No model to write a query (or none that fits): offer what can be run as it is.
        out["closest_queries"] = [
            {**q.describe(), "score": round(score, 2)} for score, q in st.registry.rank(question, 5) if score > 0
        ]
    return await anyio.to_thread.run_sync(annotate_records, out)


@mcp.tool()
@guarded("nl")
async def hg_generate_sparql(question: str, ctx: Context = None) -> Dict[str, Any]:
    """Write (but do not run) a SPARQL query for a question, grounded in the ontology.

    The query is validated: it parses, is read-only, and uses only declared, non-deprecated
    ontology terms. Use it to draft queries for review or for hg_save_query.
    """
    st = state()
    llm = _llm_for(ctx)
    if llm is None:
        return _err(503, "No LLM configured (set HG_LLM_PROVIDER).")
    entities = await st.engine.link_entities(question)
    res = await st.engine.generate(question, llm, entities, S.default_limit, execute=False)
    res["entities_linked"] = entities
    return res


@mcp.tool()
@guarded("read")
async def hg_qa_list(category: str = "", search: str = "", ctx: Context = None) -> Dict[str, Any]:
    """List predefined queries. No arguments: the categories (competency questions, lookups,
    query packs, learned). With category and/or search words: the matching queries and their
    parameters. Predefined queries are a starting set; hg_ask goes beyond them."""
    st = state()
    reg = st.registry
    if not category and not search:
        return {"categories": reg.categories()}
    rows = reg.list(category, search)
    if st.ontology.profile:
        # Say up front which queries can return anything on the served data.
        for row in rows:
            q = reg.get(row.get("id", ""))
            if q is not None:
                missing = st.engine.missing_terms(q)
                row["fits_served_data"] = not missing
                if missing:
                    row["missing_in_data"] = [compact(m) for m in missing]
    return {"queries": rows}


@mcp.tool()
@guarded("read")
async def hg_qa_run(query_id: str, params: Optional[Dict[str, Any]] = None, limit: int = 0,
                    offset: int = 0, ctx: Context = None) -> Dict[str, Any]:
    """Run a predefined query by id (see hg_qa_list). Parameters are validated and escaped."""
    q = state().registry.get(query_id)
    if q is None:
        return _err(404, f"No predefined query {query_id!r}; see hg_qa_list.")
    try:
        sparql = q.render(params or {})
    except ValueError as e:
        return _err(400, str(e), params=q.describe()["params"])
    out = await _run(sparql, _limit(limit), max(0, offset))
    if not out.get("error"):
        out.update(query_id=q.id, question=q.question)
    return out


@mcp.tool()
@guarded("sparql")
async def hg_sparql(query: str, limit: int = 0, offset: int = 0, ctx: Context = None) -> Dict[str, Any]:
    """Run a read-only SPARQL query (SELECT/ASK/CONSTRUCT/DESCRIBE) against HeritageGraph.

    Updates and SERVICE clauses are refused; hg:/crm: terms must exist in the ontology (errors
    suggest the closest declared terms). A SELECT without LIMIT is paged.
    """
    if not S.allow_raw_sparql:
        return _err(403, "Raw SPARQL is disabled on this server; use hg_ask or hg_qa_run.")
    return await _run(query, _limit(limit), max(0, offset))


@mcp.tool()
@guarded("read")
async def hg_search(text: str, limit: int = 25, ctx: Context = None) -> Dict[str, Any]:
    """Find entities (temples, deities, festivals, people, Guthis, places...) whose label contains
    the text, in any language. Returns IRIs to use with hg_describe or query parameters."""
    if not text.strip():
        return _err(400, "Empty search text.")
    st = state()
    if st.platform.enabled:
        try:
            found = await _platform("GET", "search/", params={"q": text.strip(), "page_size": min(max(1, limit), 50)})
        except PlatformError as e:
            log.warning("platform search failed, using the graph: %s", e.detail)
        else:
            rows = [
                {"name": h.get("title"), "kind": h.get("kind"), "ref": h.get("ref"), "iri": record_iri(h.get("ref")),
                 "snippet": h.get("snippet"), "page": _page(h.get("url"))}
                for h in found.get("results", [])
            ]
            return {"source": "platform search", "row_count": len(rows), "total": found.get("total"),
                    "rows": rows, "did_you_mean": found.get("did_you_mean", [])}
    q = st.registry.get("find_entities")
    return await _run(q.render({"text": text.strip(), "limit": min(max(1, limit), 200)}), 200)


async def _platform(method: str, path: str, **kwargs: Any) -> Any:
    return await anyio.to_thread.run_sync(functools.partial(state().platform.request, method, path, **kwargs))


def _page(path: Optional[str]) -> Optional[str]:
    return f"{S.site_url.rstrip('/')}{path}" if S.site_url and path else None


async def _feed(method: str, path: str, **kwargs: Any) -> Dict[str, Any]:
    try:
        return await _platform(method, path, **kwargs)
    except PlatformError as e:
        return _err(e.status, e.detail)


@mcp.tool()
@guarded("read")
async def hg_match(names: List[Dict[str, Any]], limit: int = 5, ctx: Context = None) -> Dict[str, Any]:
    """Is each of these already in the graph? Give up to 100 items with name and, when known,
    kind, place, lat and lon. Returns scored candidates with reasons. A match is a suggestion,
    not proof, and no match does not mean absent."""
    return await _feed("POST", "search/match/", json={"names": names, "limit": min(max(1, limit), 10)})


@mcp.tool()
@guarded("read")
async def hg_gaps(kind: str, field: str = "", limit: int = 50, ctx: Context = None) -> Dict[str, Any]:
    """Published records of one kind (monument, deity, festival, ...) that lack a fact,
    with a count per field."""
    params = {"kind": kind, "limit": _limit(limit), **({"field": field} if field else {})}
    return await _feed("GET", "graph/gaps/", params=params)


@mcp.tool()
@guarded("read")
async def hg_changes(since: str, kind: str = "", limit: int = 100, ctx: Context = None) -> Dict[str, Any]:
    """Published records created or updated since a date (YYYY-MM-DD) or timestamp."""
    params = {"since": since, "limit": _limit(limit), **({"kind": kind} if kind else {})}
    return await _feed("GET", "graph/changes/", params=params)


@mcp.tool()
@guarded("read")
async def hg_snapshot(ctx: Context = None) -> Dict[str, Any]:
    """Download link, checksum and date of the whole public graph as N-Triples. Use it instead
    of paging through the graph with queries."""
    return await _feed("GET", "graph/snapshot/")


@mcp.tool()
@guarded("read")
async def hg_connections(ref: str, depth: int = 2, ctx: Context = None) -> Dict[str, Any]:
    """What is one or two steps from a record. Takes a reference (hg-monument-12) or its IRI."""
    iri = record_iri(ref) or ref
    return await _feed("GET", "cidoc/kg/neighborhood/", params={"uri": iri, "depth": min(max(1, depth), 2)})


def record_info(iri: str) -> Dict[str, Any]:
    """The record's page on the site and where its content came from, as far as known."""
    st = state()
    info: Dict[str, Any] = {}
    page = record_page_url(iri, S.site_url)
    if page:
        info["page"] = page
    source = st.records.source(iri)
    if source:
        tier = provenance_tier(source)
        info["source"] = {k: v for k, v in source.items() if v}
        info["tier"] = tier
        info["tier_label"] = TIER_LABELS.get(tier, tier)
    return info


def annotate_records(out: Dict[str, Any], max_records: int = 50) -> Dict[str, Any]:
    """Add each record in the rows' page and review tier, and say plainly how
    many were imported without a person reviewing them."""
    iris: List[str] = []
    for row in out.get("rows") or []:
        for v in row.values():
            if isinstance(v, dict) and record_page_url(v.get("iri", ""), "x") and v["iri"] not in iris:
                iris.append(v["iri"])
    if not iris:
        return out
    records = {}
    for iri in iris[:max_records]:
        info = record_info(iri)
        if info:
            records[iri] = {k: info[k] for k in ("page", "tier", "tier_label") if k in info}
    if records:
        out["records"] = records
        imported = sum(1 for r in records.values() if r.get("tier") == "imported")
        if imported:
            out["provenance_note"] = (
                f"{imported} of {len(records)} records here were imported from Wikidata and have not been "
                "reviewed by a person; say so when you rely on them.")
    return out


@mcp.tool()
@guarded("read")
async def hg_describe(iri: str, include_incoming: bool = True, ctx: Context = None) -> Dict[str, Any]:
    """Everything the graph states about one entity (outgoing properties and, optionally,
    which entities point to it), with human-readable labels."""
    reg = state().registry
    try:
        out = await _run(reg.get("describe_entity").render({"entity": iri, "limit": 300}), 300)
        if include_incoming and not out.get("error"):
            inc = await _run(reg.get("entity_backlinks").render({"entity": iri, "limit": 200}), 200)
            out["incoming"] = inc.get("rows", [])
    except ValueError as e:
        return _err(400, str(e))
    if not out.get("error"):
        out["iri"] = iri
        out.pop("page", None)
        record = await anyio.to_thread.run_sync(record_info, iri)
        if record:
            out["record"] = record
    return out


@mcp.tool()
@guarded("read")
async def hg_ontology(term: str = "", search: str = "", kind: str = "", limit: int = 20,
                      ctx: Context = None) -> Dict[str, Any]:
    """Browse the HeritageGraph ontology.

    term: one term by CURIE, IRI, local name or label (e.g. "hg:Temple", "Guthi") - returns its
          definition, hierarchy, domain/range and the properties SHACL says its instances use.
    search: keywords -> best matching terms. kind: class | object_property |
          datatype_property | individual. No arguments: an overview.
    """
    o = state().ontology
    if term:
        t = o.get(term)
        if t is None:
            return _err(404, f"No ontology term {term!r}.",
                        suggestions=[x.curie for x in o.search(term, k=5)])
        d = t.as_dict()
        d["subclasses"] = [compact(x.iri) for x in o.terms.values() if t.iri in x.parents and x.kind == t.kind][:50]
        return d
    if search:
        kinds = [kind] if kind else None
        return {"terms": [x.as_dict() for x in o.search(search, kinds, k=min(max(limit, 1), 50))]}
    return {"version": o.version, "versions": o.versions, "counts": o.stats(),
            "top_classes": sorted(t.curie for t in o.terms.values()
                                  if t.kind == "class" and not t.deprecated and t.iri.startswith(
                                      "https://cair-nepal.org/heritagegraph/"))}


@mcp.tool()
@guarded("read")
async def hg_learned_queries(status: str = "pending", ctx: Context = None) -> Dict[str, Any]:
    """The growing query library beyond the predefined set: queries the generator wrote for
    earlier questions. status: pending (awaiting review) | approved | "" (all)."""
    return {"queries": state().store.list(status)[:200], "auto_learn": S.auto_learn}


@mcp.tool()
@guarded("curate", admin=True)
async def hg_save_query(question: str, sparql: str, query_id: str = "", notes: str = "",
                        ctx: Context = None) -> Dict[str, Any]:
    """Curator tool: add a query to the library, or approve a pending one (pass its query_id
    and SPARQL). The query is validated and test-run first; once saved, hg_ask reuses it for
    similar questions and uses it as an example when writing new queries."""
    st = state()
    test = await _run(sparql, 5, 0, ("SELECT", "ASK"))
    if test.get("error"):
        return test
    rec = st.store.add(question, sparql, test.get("row_count", 0), "approved", "curated",
                       query_id or None, notes)
    register_one(st.registry, rec)
    return {"saved": rec["id"], "status": "approved", "test_rows": test.get("row_count")}


@mcp.tool()
@guarded("read")
async def hg_status(ctx: Context = None) -> Dict[str, Any]:
    """Server status: KG backend and size, ontology version, query library, LLM, limits."""
    st = state()
    n = await anyio.to_thread.run_sync(st.kg.triple_count)
    sources = await anyio.to_thread.run_sync(st.records.count)
    return {
        "server": SERVER_NAME, "version": SERVER_VERSION,
        "kg": {"backend": st.kg.name, "triples": n, "reasoning": getattr(st.kg, "reasoning", "store")},
        "ontology": {"version": st.ontology.version, "versions": st.ontology.versions,
                     # The schema the platform's graph is written in (ontology/HeritageGraph.yaml);
                     # "version" is the first file loaded, the bundled release.
                     "platform_vocabulary": st.ontology.versions.get(PLATFORM_VOCABULARY),
                     "shapes_loaded": st.ontology.has_shapes,
                     **st.ontology.stats()},
        "platform": {"api": S.platform_api_url or None, "site": S.site_url or None,
                     "graph": S.default_graph or None, "record_sources": sources,
                     "service_key": bool(S.platform_service_key),
                     "error": st.records.error},
        "graph_profile": ({k: st.ontology.profile.get(k) for k in ("graph", "profiled_on", "triples")}
                          if st.ontology.profile else None),
        "queries": st.registry.categories(),
        "nl": {"mode": S.nl_mode, "llm_provider": S.llm_provider or "none",
               "llm_model": getattr(st.llm, "model", None), "llm_error": st.llm_error,
               "llm_calls_today": st.budget.used, "llm_daily_budget": st.budget.cap,
               "auto_learn": S.auto_learn},
        "rate_limits": {"window_s": S.rl_window_s, "read": S.rl_read, "sparql": S.rl_sparql,
                        "nl": S.rl_nl, "inflight_per_caller": S.rl_inflight_per_caller,
                        "enabled": S.rl_enabled},
    }


# --------------------------------------------------------------------------- #
# resources & prompt
# --------------------------------------------------------------------------- #

@mcp.resource("heritagegraph://ontology/overview")
def ontology_overview() -> str:
    """Compact listing of HeritageGraph classes and their SHACL-declared properties."""
    o = state().ontology
    loaded = ", ".join(f"{iri.rsplit('/', 1)[-1] or iri} {v}" for iri, v in o.versions.items())
    lines = [f"HeritageGraph ontology {o.version} (loaded: {loaded})", ""]
    for t in sorted(o.terms.values(), key=lambda t: t.curie):
        if t.kind == "class" and not t.deprecated and t.iri.startswith("https://cair-nepal.org/heritagegraph/"):
            lines.append(t.line())
    return "\n".join(lines)


@mcp.resource("heritagegraph://queries/catalog")
def query_catalog() -> str:
    """All predefined and learned queries (id, category, question)."""
    return "\n".join(f"{q.id}\t{q.category}\t{q.question}" for q in state().registry.all())


@mcp.prompt()
def explore_heritage(topic: str) -> str:
    """Guided exploration of a heritage topic (a site, deity, festival or institution)."""
    return (f"Explore what HeritageGraph knows about {topic}. First hg_search for it, then "
            f"hg_describe the best match, then use hg_ask for 2-3 follow-up questions (its rituals, "
            f"custodians, history and any contested claims). Cite the SPARQL source of each answer.")


@mcp.custom_route("/healthz", methods=["GET"])
async def healthz(request):  # pragma: no cover - HTTP only
    from starlette.responses import JSONResponse
    return JSONResponse({"ok": True, "server": SERVER_NAME, "version": SERVER_VERSION})


async def readiness() -> Dict[str, Any]:
    """Can the server answer? One cheap ASK against the graph it serves."""
    st = state()
    try:
        with anyio.fail_after(S.sparql_timeout_s):
            res = await anyio.to_thread.run_sync(st.kg.query, "ASK { ?s ?p ?o }")
        kg = {"ok": bool(res.get("boolean")), "backend": st.kg.name}
        if not kg["ok"]:
            kg["detail"] = "the graph is empty"
    except (KGError, TimeoutError) as e:
        kg = {"ok": False, "backend": st.kg.name, "detail": str(e)[:200] or "timed out"}
    return {"ok": kg["ok"], "kg": kg,
            "platform": {"api": S.platform_api_url or None, "error": st.records.error}}


@mcp.custom_route("/readyz", methods=["GET"])
async def readyz(request):  # pragma: no cover - HTTP only
    from starlette.responses import JSONResponse
    out = await readiness()
    return JSONResponse(out, status_code=200 if out["ok"] else 503)


def metrics_text() -> str:
    st = state()
    return METRICS.render({
        "hg_mcp_llm_calls_today": ("LLM calls made today.", st.budget.used),
        "hg_mcp_llm_daily_budget": ("LLM calls allowed per day.", st.budget.cap),
        "hg_mcp_record_sources": ("Records with a known source from the platform.", len(st.records)),
        "hg_mcp_platform_up": ("1 when the last read of the platform API worked.",
                               0 if st.records.error else 1),
    })


@mcp.custom_route("/metrics", methods=["GET"])
async def metrics(request):  # pragma: no cover - HTTP only
    from starlette.responses import PlainTextResponse

    from .http_app import key_ok
    auth = request.headers.get("authorization", "")
    token = auth[7:].strip() if auth.lower().startswith("bearer ") else ""
    internal = request.headers.get("host", "") in S.metrics_hosts
    if not internal and not (S.metrics_token and key_ok(token, [S.metrics_token])):
        return PlainTextResponse("Not Found", status_code=404)
    return PlainTextResponse(metrics_text(), media_type="text/plain; version=0.0.4")


def startup_report(s) -> List[str]:
    """What the server will do, for the log at start. Counts keys, never shows them.
    Lines starting with "warning:" point at a risky hosted set-up."""
    lines = [f"transport={s.transport} backend={s.kg_backend} graph={s.default_graph or 'default'}",
             f"llm={s.llm_provider} model={s.llm_model or '-'} nl_mode={s.nl_mode} "
             f"daily_budget={s.rl_llm_daily} auto_learn={s.auto_learn}",
             f"api_keys={len(s.api_keys)} admin_keys={len(s.admin_keys)} "
             f"allowed_hosts={','.join(s.allowed_hosts) or '-'} platform_service_key={bool(s.platform_service_key)}"]
    if s.is_remote:
        if not s.api_keys:
            lines.append("warning: no MCP_API_KEYS: anyone who can reach /mcp may call the tools")
        if not s.allowed_hosts and s.host not in ("127.0.0.1", "localhost", "::1"):
            lines.append("warning: no MCP_ALLOWED_HOSTS: any Host header is answered")
        if not s.trusted_proxies:
            lines.append("warning: no MCP_TRUSTED_PROXIES: behind a proxy, every caller shares its IP's limits")
    if s.kg_backend == "sparql" and s.platform_api_url and not s.platform_service_key:
        lines.append("warning: no HG_PLATFORM_SERVICE_KEY: all queries share the platform's per-IP SPARQL limit")
    return lines


def warm_record_sources(st: "State"):
    """Fetch record sources in the background, so the first answer that links
    records does not wait up to the API timeout for them. Returns the thread."""
    import threading
    if not st.records.enabled:
        return None
    t = threading.Thread(target=st.records.count, name="record-sources", daemon=True)
    t.start()
    return t


def main() -> None:
    from .logs import setup
    setup(S.log_level, S.log_json)
    for line in startup_report(S):
        (log.warning if line.startswith("warning:") else log.info)(line)
    st = state()  # load ontology + KG eagerly so the first call is fast and errors surface at start
    warm_record_sources(st)
    if S.transport in ("http", "streamable-http"):
        from .http_app import serve
        serve(mcp, S)
        return
    mcp.run(transport=S.transport)


if __name__ == "__main__":
    main()
