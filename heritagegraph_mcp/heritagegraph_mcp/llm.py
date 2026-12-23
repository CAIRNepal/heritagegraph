"""Model providers for routing, SPARQL generation and answer synthesis.

    anthropic - Anthropic Messages API
    openai    - any OpenAI-compatible /chat/completions server: OpenAI, Ollama
                (HG_LLM_BASE_URL=http://localhost:11434/v1), vLLM, LM Studio, ...
    openrouter - OpenRouter (the key the platform's assistant uses); the model
                must be named, e.g. HG_LLM_MODEL=anthropic/claude-haiku-4.5
    sampling  - MCP sampling: the server asks the *client's* model to complete
                the prompt. No API key on the server; works with clients that
                support sampling. Falls back to no-LLM mode where unsupported.

All providers are async and stateless; concurrency and spend are bounded by
the caller (nlq.py) with a semaphore and the daily budget.
"""

from __future__ import annotations

import asyncio
from typing import Any, Optional, Protocol

import httpx


class LLMUnavailable(RuntimeError):
    pass


class LLM(Protocol):
    name: str

    async def complete(self, system: str, user: str, max_tokens: int = 1500) -> str: ...


def _retry_after(r: httpx.Response, attempt: int) -> float:
    """Seconds to wait before retrying a 429: the server's Retry-After when it
    gives one in seconds, else 2, 4, 8 ... seconds."""
    try:
        return max(0.0, float(r.headers.get("retry-after", "")))
    except ValueError:
        return float(2 ** (attempt + 1))


async def _post(url: str, body: dict, headers: dict, timeout: float, transport: Any = None,
                retries: int = 2, max_wait: float = 60.0, sleep=asyncio.sleep) -> httpx.Response:
    """POST to a model API. Any failure to get an answer is LLMUnavailable, so
    callers fall back to the no-LLM path instead of failing the tool call.

    A 429 (rate limited) is retried up to ``retries`` times, waiting as long as
    the server asks but never more than ``max_wait`` seconds: providers with a
    per-minute token budget (Groq, OpenRouter's free tier) answer the next
    request a few seconds later."""
    for attempt in range(retries + 1):
        try:
            async with httpx.AsyncClient(timeout=timeout, transport=transport) as c:
                r = await c.post(url, json=body, headers=headers)
        except httpx.TimeoutException as e:
            raise LLMUnavailable("LLM timed out") from e
        except httpx.HTTPError as e:
            raise LLMUnavailable(f"Could not reach the LLM: {e.__class__.__name__}") from e
        if r.status_code == 429 and attempt < retries:
            wait = _retry_after(r, attempt)
            if wait <= max_wait:
                await sleep(wait)
                continue
        break
    if r.status_code >= 400:
        raise LLMUnavailable(f"LLM error HTTP {r.status_code}: {r.text[:200]}")
    return r


class AnthropicLLM:
    name = "anthropic"

    def __init__(self, api_key: str, model: str = "", base_url: str = "", timeout_s: float = 60,
                 transport: Any = None):
        if not api_key:
            raise ValueError("HG_LLM_API_KEY is required for the anthropic provider")
        self.model = model or "claude-sonnet-5-5"
        self.url = (base_url or "https://api.anthropic.com").rstrip("/") + "/v1/messages"
        self._headers = {"x-api-key": api_key, "anthropic-version": "2023-06-01",
                         "content-type": "application/json"}
        self._timeout = timeout_s
        self._transport = transport
        self.retries, self.max_wait = 2, 60.0   # rate-limit retries; make_llm sets them

    async def complete(self, system: str, user: str, max_tokens: int = 1500) -> str:
        body = {"model": self.model, "max_tokens": max_tokens, "system": system,
                "messages": [{"role": "user", "content": user}], "temperature": 0}
        r = await _post(self.url, body, self._headers, self._timeout, self._transport, self.retries, self.max_wait)
        data = r.json()
        return "".join(b.get("text", "") for b in data.get("content", []) if b.get("type") == "text")


class OpenAICompatibleLLM:
    name = "openai"

    def __init__(self, api_key: str = "", model: str = "", base_url: str = "", timeout_s: float = 60,
                 transport: Any = None):
        self.model = model or "gpt-4o-mini"
        self.url = (base_url or "https://api.openai.com/v1").rstrip("/") + "/chat/completions"
        self._headers = {"content-type": "application/json"}
        if api_key:
            self._headers["authorization"] = f"Bearer {api_key}"
        self._timeout = timeout_s
        self._transport = transport
        self.retries, self.max_wait = 2, 60.0   # rate-limit retries; make_llm sets them

    async def complete(self, system: str, user: str, max_tokens: int = 1500) -> str:
        body = {"model": self.model, "max_tokens": max_tokens, "temperature": 0,
                "messages": [{"role": "system", "content": system},
                             {"role": "user", "content": user}]}
        r = await _post(self.url, body, self._headers, self._timeout, self._transport, self.retries, self.max_wait)
        try:
            data = r.json()
        except ValueError as e:
            raise LLMUnavailable("LLM gave no answer: the reply was not JSON") from e
        try:
            return data["choices"][0]["message"]["content"] or ""
        except (KeyError, IndexError, TypeError) as e:
            # OpenRouter reports an upstream failure as 200 with {"error": ...}.
            err = data.get("error") if isinstance(data, dict) else None
            detail = (err.get("message") if isinstance(err, dict) else err) or "no choices in the reply"
            raise LLMUnavailable(f"LLM gave no answer: {str(detail)[:200]}") from e


OPENROUTER_URL = "https://openrouter.ai/api/v1"


class OpenRouterLLM(OpenAICompatibleLLM):
    """OpenRouter: OpenAI-compatible, plus its optional attribution headers.

    The model must be named (e.g. anthropic/claude-haiku-4.5): OpenRouter has
    no sensible default, and the bill depends on it."""

    name = "openrouter"

    def __init__(self, api_key: str, model: str, base_url: str = "", timeout_s: float = 60,
                 referer: str = "", title: str = "", transport: Any = None):
        if not api_key:
            raise ValueError("HG_LLM_API_KEY is required for the openrouter provider")
        if not model:
            raise ValueError("HG_LLM_MODEL is required for the openrouter provider")
        super().__init__(api_key, model, base_url or OPENROUTER_URL, timeout_s, transport)
        if referer:
            self._headers["http-referer"] = referer
        if title:
            self._headers["x-title"] = title


class SamplingLLM:
    """Delegates to the connected MCP client's model via sampling/createMessage."""

    name = "sampling"

    def __init__(self, session: Any, request_id: Any = None):
        self._session = session
        self._request_id = request_id

    async def complete(self, system: str, user: str, max_tokens: int = 1500) -> str:
        from mcp.types import ClientCapabilities, SamplingCapability, SamplingMessage, TextContent

        # A client that cannot sample may never answer the request, which would
        # leave the tool call hanging.
        if not self._session.check_client_capability(ClientCapabilities(sampling=SamplingCapability())):
            raise LLMUnavailable("This MCP client does not support sampling")
        try:
            res = await self._session.create_message(
                messages=[SamplingMessage(role="user", content=TextContent(type="text", text=user))],
                system_prompt=system, max_tokens=max_tokens, temperature=0,
                # Send on the tool call's own stream; clients need not open another.
                related_request_id=self._request_id)
        except Exception as e:  # client lacks sampling, or user declined
            raise LLMUnavailable(f"MCP client did not complete the sampling request: {e}") from e
        content = getattr(res, "content", None)
        return getattr(content, "text", "") or ""


def make_llm(settings, session: Optional[Any] = None, request_id: Any = None) -> Optional[LLM]:
    llm = _make_llm(settings, session, request_id)
    if llm is not None and hasattr(llm, "retries"):
        llm.retries, llm.max_wait = settings.llm_retries, settings.llm_retry_max_wait_s
    return llm


def _make_llm(settings, session: Optional[Any] = None, request_id: Any = None) -> Optional[LLM]:
    p = settings.llm_provider
    if p == "anthropic":
        return AnthropicLLM(settings.llm_api_key, settings.llm_model, settings.llm_base_url,
                            settings.llm_timeout_s)
    if p == "openrouter":
        return OpenRouterLLM(settings.llm_api_key, settings.llm_model, settings.llm_base_url,
                             settings.llm_timeout_s, settings.llm_referer, settings.llm_title)
    if p in ("openai", "ollama", "vllm"):
        return OpenAICompatibleLLM(settings.llm_api_key, settings.llm_model, settings.llm_base_url,
                                   settings.llm_timeout_s)
    if p == "sampling":
        return SamplingLLM(session, request_id) if session is not None else None
    return None
