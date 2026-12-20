"""Runtime configuration, read once from the environment.

Every knob has a safe default so `python -m heritagegraph_mcp` works out of the
box against the vendored ontology + Kathmandu demonstrator ABox in ./data.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import List, Optional

_PKG_ROOT = Path(__file__).resolve().parents[1]
_DATA = _PKG_ROOT / "data"


def _env(name: str, default: str = "") -> str:
    return os.getenv(name, default).strip()


def _int(name: str, default: int) -> int:
    try:
        return int(_env(name, str(default)))
    except ValueError:
        return default


def _float(name: str, default: float) -> float:
    try:
        return float(_env(name, str(default)))
    except ValueError:
        return default


def _bool(name: str, default: bool) -> bool:
    v = _env(name, "")
    if not v:
        return default
    return v.lower() in ("1", "true", "yes", "on")


def _list(name: str, default: str = "") -> List[str]:
    return [x.strip() for x in _env(name, default).split(",") if x.strip()]


def _platform_origin(endpoint: str) -> str:
    """https://api.example.org for https://api.example.org/api/v1/sparql/ or .../sparql/."""
    for marker in ("/api/v1/", "/sparql"):
        if marker in endpoint:
            return endpoint.split(marker, 1)[0]
    return ""


@dataclass
class Settings:
    # --- transport -----------------------------------------------------------
    transport: str = field(default_factory=lambda: _env("MCP_TRANSPORT", "stdio").lower().replace("_", "-"))
    host: str = field(default_factory=lambda: _env("MCP_HOST", "127.0.0.1"))
    port: int = field(default_factory=lambda: _int("MCP_PORT", 8080))

    # --- knowledge graph backend --------------------------------------------
    # "local"  : rdflib in-process graph loaded from HG_DATA_FILES (dev / small KGs)
    # "sparql" : any SPARQL 1.1 endpoint (GraphDB, Fuseki, Oxigraph, Virtuoso, BrainKB)
    kg_backend: str = field(default_factory=lambda: _env("HG_KG_BACKEND", "local").lower())
    sparql_endpoint: str = field(default_factory=lambda: _env("HG_SPARQL_ENDPOINT"))
    sparql_user: str = field(default_factory=lambda: _env("HG_SPARQL_USER"))
    sparql_password: str = field(default_factory=lambda: _env("HG_SPARQL_PASSWORD"))
    sparql_bearer: str = field(default_factory=lambda: _env("HG_SPARQL_BEARER"))
    # The platform's SPARQL_SERVICE_KEY, sent as X-HeritageGraph-Server-Key so all
    # of this server's queries share one platform throttle bucket instead of
    # the per-IP limit. Never logged or shown in hg_status.
    platform_service_key: str = field(default_factory=lambda: _env("HG_PLATFORM_SERVICE_KEY"))
    # Named graph every query is confined to (FROM <graph>). The platform keeps
    # its published data in graph/public; its default graph is empty, and its
    # other graphs (provenance, inferred, schema) are not for public queries.
    # Defaults to graph/public with HG_KG_BACKEND=sparql; "" disables.
    default_graph: str = field(default_factory=lambda: _env(
        "HG_DEFAULT_GRAPH",
        "https://cair-nepal.org/heritagegraph/graph/public" if _env("HG_KG_BACKEND", "local").lower() == "sparql"
        else ""))
    sparql_timeout_s: float = field(default_factory=lambda: _float("HG_SPARQL_TIMEOUT_S", 30.0))
    data_files: List[str] = field(default_factory=lambda: _list(
        "HG_DATA_FILES", f"{_DATA / 'HeritageGraph.ttl'},{_DATA / 'kathmandu-mini-abox.ttl'}"))

    # --- the HeritageGraph platform (record provenance and pages) -------------
    # Its API serves each record's source and review status. Defaults to the
    # origin of HG_SPARQL_ENDPOINT when that is the platform's /api/v1/... or
    # /sparql/ route; "" turns provenance lines off.
    platform_api_url: str = field(default_factory=lambda: _env(
        "HG_PLATFORM_API_URL", _platform_origin(_env("HG_SPARQL_ENDPOINT"))))
    # The site whose /records/<segment>/<pk> pages answers link to.
    site_url: str = field(default_factory=lambda: _env("HG_SITE_URL", "https://heritagegraph.xyz"))
    # The address clients connect to, shown on the page a browser gets at /mcp.
    public_url: str = field(
        default_factory=lambda: _env("MCP_PUBLIC_URL", "https://heritagegraph.cair-nepal.org/mcp")
    )
    docs_url: str = field(default_factory=lambda: _env("MCP_DOCS_URL", ""))
    record_sources_ttl_s: float = field(default_factory=lambda: _float("HG_RECORD_SOURCES_TTL_S", 600.0))

    # --- ontology (always parsed locally; drives NL->SPARQL grounding) --------
    # The bundled HeritageGraph release plus the platform vocabulary generated
    # from the live schema (data/platform/, scripts/sync_platform_vocab.py).
    # HG_ONTOLOGY_FILE, if set, replaces the list with that one file.
    ontology_files: List[str] = field(default_factory=lambda: (
        [_env("HG_ONTOLOGY_FILE")] if _env("HG_ONTOLOGY_FILE") else _list(
            "HG_ONTOLOGY_FILES",
            f"{_DATA / 'HeritageGraph.ttl'},{_DATA / 'platform' / 'HeritageGraph-platform.ttl'}")))
    # What the served graph actually contains (scripts/profile_graph.py). Used
    # to prefer terms that return rows and to skip library queries the data
    # cannot answer. Defaults to the platform profile when serving a SPARQL
    # endpoint (the platform); none for the bundled demo data. "none" disables.
    graph_profile: str = field(default_factory=lambda: _env(
        "HG_GRAPH_PROFILE",
        str(_DATA / "platform" / "graph-profile.json") if _env("HG_KG_BACKEND", "local").lower() == "sparql"
        else "none"))
    shapes_file: str = field(default_factory=lambda: _env("HG_SHAPES_FILE", str(_DATA / "HeritageGraph.shacl.ttl")))
    # Local backend only: materialise the OWL 2 RL closure at load ("owlrl") so
    # questions phrased in plain CIDOC-CRM / PROV-O terms also find HG data
    # (what examples/queries/cq-inference.rq tests). Remote stores do their own.
    reasoning: str = field(default_factory=lambda: _env("HG_REASONING", "none").lower())
    cq_file: str = field(default_factory=lambda: _env("HG_CQ_FILE", str(_DATA / "cq-abox-32.rq")))
    # Namespaces whose terms must exist in the ontology when used in a query.
    checked_namespaces: List[str] = field(default_factory=lambda: _list(
        "HG_CHECKED_NAMESPACES",
        "https://cair-nepal.org/heritagegraph/,http://www.cidoc-crm.org/cidoc-crm/"))
    # IRIs under these prefixes are instance data, never vocabulary.
    instance_prefixes: List[str] = field(default_factory=lambda: _list(
        "HG_INSTANCE_PREFIXES",
        "https://cair-nepal.org/heritagegraph/example/,https://cair-nepal.org/heritagegraph/resource/"))

    # --- query limits ---------------------------------------------------------
    default_limit: int = field(default_factory=lambda: _int("HG_DEFAULT_LIMIT", 50))
    max_limit: int = field(default_factory=lambda: _int("HG_MAX_LIMIT", 500))
    max_query_chars: int = field(default_factory=lambda: _int("HG_MAX_QUERY_CHARS", 20000))
    allow_raw_sparql: bool = field(default_factory=lambda: _bool("HG_ALLOW_RAW_SPARQL", True))

    # --- LLM (NL routing, SPARQL generation, answer synthesis) ----------------
    # anthropic | openai (any OpenAI-compatible server: OpenAI, Ollama, vLLM) |
    # sampling (borrow the MCP client's own model) | none
    llm_provider: str = field(default_factory=lambda: _env("HG_LLM_PROVIDER", "none").lower())
    llm_model: str = field(default_factory=lambda: _env("HG_LLM_MODEL"))
    llm_api_key: str = field(default_factory=lambda: _env("HG_LLM_API_KEY"))
    llm_base_url: str = field(default_factory=lambda: _env("HG_LLM_BASE_URL"))
    # OpenRouter attribution headers (optional): HTTP-Referer and X-Title.
    llm_referer: str = field(default_factory=lambda: _env("HG_LLM_REFERER"))
    llm_title: str = field(default_factory=lambda: _env("HG_LLM_TITLE", "HeritageGraph MCP"))
    # Retries after a 429 from the model API, and the longest wait for one.
    llm_retries: int = field(default_factory=lambda: _int("HG_LLM_RETRIES", 2))
    llm_retry_max_wait_s: float = field(default_factory=lambda: _float("HG_LLM_RETRY_MAX_WAIT_S", 60.0))
    llm_timeout_s: float = field(default_factory=lambda: _float("HG_LLM_TIMEOUT_S", 60.0))
    llm_max_tokens: int = field(default_factory=lambda: _int("HG_LLM_MAX_TOKENS", 1500))
    gen_max_attempts: int = field(default_factory=lambda: _int("HG_GEN_MAX_ATTEMPTS", 3))
    ontology_context_chars: int = field(default_factory=lambda: _int("HG_ONTOLOGY_CONTEXT_CHARS", 9000))
    # Lexical score at/above which a canned query is used without asking the LLM.
    route_direct_threshold: float = field(default_factory=lambda: _float("HG_ROUTE_DIRECT_THRESHOLD", 0.72))
    # Lexical score below which a canned query is never considered.
    route_min_threshold: float = field(default_factory=lambda: _float("HG_ROUTE_MIN_THRESHOLD", 0.25))
    # Without an LLM, the lexical score a query without parameters needs before
    # its rows are given as the answer. Below it the question is declined: a
    # weak word overlap ("Which Guthi organises Ghode Jatra?" -> all festivals)
    # answers a different question.
    route_nollm_min: float = field(default_factory=lambda: _float("HG_ROUTE_NOLLM_MIN", 0.4))
    plan_cache_size: int = field(default_factory=lambda: _int("HG_PLAN_CACHE_SIZE", 512))
    plan_cache_ttl_s: int = field(default_factory=lambda: _int("HG_PLAN_CACHE_TTL_S", 86400))
    # How hg_ask answers:
    #   hybrid     - predefined query when one truly fits, else generate (default)
    #   generate   - always generate from the ontology; predefined queries are
    #                used only as few-shot examples
    #   predefined - never generate (no LLM-written SPARQL reaches the KG)
    nl_mode: str = field(default_factory=lambda: _env("HG_NL_MODE", "hybrid").lower())
    # Extra predefined query packs: comma-separated .rq files or directories.
    query_packs: List[str] = field(default_factory=lambda: _list("HG_QUERY_PACKS", str(_PKG_ROOT / "queries")))
    # JSONL store of generated + curated queries (the growing query library).
    learned_store: str = field(
        default_factory=lambda: _env("HG_LEARNED_STORE", str(_PKG_ROOT / "state" / "learned_queries.jsonl"))
    )
    # true: a generated query that returns rows is immediately reusable by the
    # router. false (default): it is stored as pending until a curator approves
    # it with hg_save_query.
    auto_learn: bool = field(default_factory=lambda: _bool("HG_AUTO_LEARN", False))
    # Keys allowed to call curator tools (hg_save_query) on a remote deployment.
    admin_keys: List[str] = field(default_factory=lambda: _list("MCP_ADMIN_KEYS"))

    # --- auth (remote only) -----------------------------------------------------
    # Comma-separated API keys. Empty = public read-only server.
    api_keys: List[str] = field(default_factory=lambda: _list("MCP_API_KEYS"))
    trusted_proxies: List[str] = field(default_factory=lambda: _list("MCP_TRUSTED_PROXIES"))
    # Host headers the MCP endpoint answers (DNS-rebinding protection), e.g.
    # "heritagegraph.cair-nepal.org,127.0.0.1:*". Empty: only localhost when bound to
    # localhost, anything when bound to 0.0.0.0 (the SDK's default).
    allowed_hosts: List[str] = field(default_factory=lambda: _list("MCP_ALLOWED_HOSTS"))
    # Browser Origins allowed to call the MCP endpoint. Requests without an
    # Origin (desktop and CLI clients) always pass.
    allowed_origins: List[str] = field(default_factory=lambda: _list("MCP_ALLOWED_ORIGINS"))
    # Bearer token Prometheus sends to scrape /metrics. Empty: /metrics answers 404.
    metrics_token: str = field(default_factory=lambda: _env("MCP_METRICS_TOKEN"))
    # Host headers for which /metrics answers without the token: the internal
    # service name Prometheus scrapes (e.g. "mcp:8080"). The public proxy routes
    # by Host, so a request from outside never arrives with one of these.
    metrics_hosts: List[str] = field(default_factory=lambda: _list("MCP_METRICS_HOSTS"))
    # --- logging ----------------------------------------------------------------
    log_level: str = field(default_factory=lambda: _env("MCP_LOG_LEVEL", "INFO").upper())
    # One JSON object per line, for a log collector; plain text otherwise.
    log_json: bool = field(default_factory=lambda: _bool("MCP_LOG_JSON", False))

    # --- rate limiting ----------------------------------------------------------
    rl_enabled: bool = field(default_factory=lambda: _bool("MCP_RATELIMIT_ENABLED", True))
    rl_exempt_local: bool = field(default_factory=lambda: _bool("MCP_RATELIMIT_EXEMPT_STDIO", True))
    rl_window_s: int = field(default_factory=lambda: _int("MCP_RATELIMIT_WINDOW_SEC", 60))
    rl_read: int = field(default_factory=lambda: _int("MCP_RATELIMIT_READ_PER_WINDOW", 120))
    rl_sparql: int = field(default_factory=lambda: _int("MCP_RATELIMIT_SPARQL_PER_WINDOW", 30))
    rl_nl: int = field(default_factory=lambda: _int("MCP_RATELIMIT_NL_PER_WINDOW", 15))
    rl_llm_daily: int = field(default_factory=lambda: _int("MCP_LLM_DAILY_BUDGET", 2000))
    rl_inflight_per_caller: int = field(default_factory=lambda: _int("MCP_MAX_INFLIGHT_PER_CALLER", 4))
    rl_max_keys: int = field(default_factory=lambda: _int("MCP_RATELIMIT_MAX_KEYS", 20000))
    llm_concurrency: int = field(default_factory=lambda: _int("HG_LLM_CONCURRENCY", 4))

    @property
    def is_remote(self) -> bool:
        return self.transport in ("http", "streamable-http", "sse")

    def llm_enabled(self) -> bool:
        return self.llm_provider not in ("", "none")


_SETTINGS: Optional[Settings] = None


def settings() -> Settings:
    global _SETTINGS
    if _SETTINGS is None:
        _SETTINGS = Settings()
    return _SETTINGS


def reset_settings(s: Optional[Settings] = None) -> None:
    """Tests only."""
    global _SETTINGS
    _SETTINGS = s
