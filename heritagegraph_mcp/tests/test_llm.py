"""Model providers against mocked APIs: every failure is LLMUnavailable."""

import asyncio

import httpx
import pytest

from heritagegraph_mcp.llm import AnthropicLLM, LLMUnavailable, OpenAICompatibleLLM, SamplingLLM


def _openai(handler, **kw):
    return OpenAICompatibleLLM("k", "m", "https://llm.test/v1", transport=httpx.MockTransport(handler), **kw)


def _anthropic(handler):
    return AnthropicLLM("k", "m", "https://llm.test", transport=httpx.MockTransport(handler))


def run(c):
    return asyncio.run(c)


def test_openai_compatible_answer():
    def handler(request):
        assert request.url.path == "/v1/chat/completions"
        assert request.headers["authorization"] == "Bearer k"
        return httpx.Response(200, json={"choices": [{"message": {"content": "SELECT 1"}}]})

    assert run(_openai(handler).complete("sys", "user")) == "SELECT 1"


def test_anthropic_answer():
    def handler(request):
        assert request.url.path == "/v1/messages"
        return httpx.Response(200, json={"content": [{"type": "text", "text": "hi"}]})

    assert run(_anthropic(handler).complete("sys", "user")) == "hi"


@pytest.mark.parametrize("make", [_openai, _anthropic])
def test_http_errors_are_unavailable(make):
    with pytest.raises(LLMUnavailable, match="HTTP 503"):
        run(make(lambda r: httpx.Response(503, text="overloaded")).complete("s", "u"))


@pytest.mark.parametrize("make", [_openai, _anthropic])
def test_timeouts_are_unavailable(make):
    def handler(request):
        raise httpx.ReadTimeout("slow", request=request)

    with pytest.raises(LLMUnavailable, match="timed out"):
        run(make(handler).complete("s", "u"))


@pytest.mark.parametrize("make", [_openai, _anthropic])
def test_connection_failures_are_unavailable(make):
    def handler(request):
        raise httpx.ConnectError("refused", request=request)

    with pytest.raises(LLMUnavailable, match="ConnectError"):
        run(make(handler).complete("s", "u"))


@pytest.mark.parametrize("reply,detail", [
    ({"error": {"message": "Provider returned error", "code": 502}}, "Provider returned error"),
    ({"choices": []}, "no choices"),
    ({"choices": [{}]}, "no choices"),
])
def test_a_200_without_an_answer_is_unavailable(reply, detail):
    with pytest.raises(LLMUnavailable, match=detail):
        run(_openai(lambda r: httpx.Response(200, json=reply)).complete("s", "u"))


def test_a_200_that_is_not_json_is_unavailable():
    with pytest.raises(LLMUnavailable):
        run(_openai(lambda r: httpx.Response(200, text="<html>gateway</html>")).complete("s", "u"))


def test_openrouter_sends_its_headers_to_its_api():
    from heritagegraph_mcp.llm import OpenRouterLLM

    def handler(request):
        assert str(request.url) == "https://openrouter.ai/api/v1/chat/completions"
        assert request.headers["authorization"] == "Bearer or-key"
        assert request.headers["http-referer"] == "https://heritagegraph.xyz"
        assert request.headers["x-title"] == "HeritageGraph MCP"
        assert request.read() and b'"model":"anthropic/claude-haiku-4.5"' in request.read().replace(b" ", b"")
        return httpx.Response(200, json={"choices": [{"message": {"content": "ok"}}]})

    llm = OpenRouterLLM("or-key", "anthropic/claude-haiku-4.5", referer="https://heritagegraph.xyz",
                        title="HeritageGraph MCP", transport=httpx.MockTransport(handler))
    assert run(llm.complete("s", "u")) == "ok"


@pytest.mark.parametrize("key,model,missing", [("", "m", "HG_LLM_API_KEY"), ("k", "", "HG_LLM_MODEL")])
def test_openrouter_needs_a_key_and_a_model(key, model, missing):
    from heritagegraph_mcp.llm import OpenRouterLLM

    with pytest.raises(ValueError, match=missing):
        OpenRouterLLM(key, model)


def test_make_llm_builds_openrouter(monkeypatch):
    from heritagegraph_mcp.config import Settings
    from heritagegraph_mcp.llm import OpenRouterLLM, make_llm

    for k, v in {"HG_LLM_PROVIDER": "openrouter", "HG_LLM_API_KEY": "k", "HG_LLM_MODEL": "m",
                 "HG_LLM_REFERER": "https://heritagegraph.xyz"}.items():
        monkeypatch.setenv(k, v)
    llm = make_llm(Settings())
    assert isinstance(llm, OpenRouterLLM) and llm.url.startswith("https://openrouter.ai/")
    assert llm._headers["http-referer"] == "https://heritagegraph.xyz"


# -- rate limits --------------------------------------------------------------------

def _limited_then_ok(n_429, retry_after="1"):
    calls = []

    def handler(request):
        calls.append(1)
        if len(calls) <= n_429:
            return httpx.Response(429, headers={"retry-after": retry_after}, text="rate limited")
        return httpx.Response(200, json={"choices": [{"message": {"content": "ok"}}]})
    return handler, calls


def test_a_rate_limit_is_waited_out_and_retried():
    from heritagegraph_mcp.llm import _post

    handler, calls = _limited_then_ok(2)
    waits = []

    async def sleep(s):
        waits.append(s)

    r = run(_post("https://llm.test/v1/chat/completions", {}, {}, 5, httpx.MockTransport(handler),
                  retries=2, max_wait=60, sleep=sleep))
    assert r.status_code == 200 and len(calls) == 3 and waits == [1.0, 1.0]


def test_rate_limit_retries_run_out():
    from heritagegraph_mcp.llm import _post

    handler, calls = _limited_then_ok(5)

    async def sleep(s):
        pass

    with pytest.raises(LLMUnavailable, match="HTTP 429"):
        run(_post("https://llm.test/x", {}, {}, 5, httpx.MockTransport(handler), retries=2, sleep=sleep))
    assert len(calls) == 3


def test_a_wait_longer_than_allowed_is_not_waited():
    from heritagegraph_mcp.llm import _post

    handler, calls = _limited_then_ok(1, retry_after="3600")
    with pytest.raises(LLMUnavailable, match="HTTP 429"):
        run(_post("https://llm.test/x", {}, {}, 5, httpx.MockTransport(handler), retries=2, max_wait=60))
    assert len(calls) == 1


def test_make_llm_applies_the_retry_settings(monkeypatch):
    from heritagegraph_mcp.config import Settings
    from heritagegraph_mcp.llm import make_llm

    for k, v in {"HG_LLM_PROVIDER": "openai", "HG_LLM_RETRIES": "5", "HG_LLM_RETRY_MAX_WAIT_S": "20"}.items():
        monkeypatch.setenv(k, v)
    llm = make_llm(Settings())
    assert (llm.retries, llm.max_wait) == (5, 20.0)


class _Session:
    def __init__(self, can_sample):
        self.can_sample, self.sent = can_sample, []

    def check_client_capability(self, capability):
        return self.can_sample

    async def create_message(self, **kwargs):
        self.sent.append(kwargs)
        return type("R", (), {"content": type("C", (), {"text": "SELECT 1"})()})()


def test_sampling_is_not_requested_from_a_client_that_cannot_answer():
    session = _Session(can_sample=False)
    with pytest.raises(LLMUnavailable, match="does not support sampling"):
        run(SamplingLLM(session, 7).complete("sys", "user"))
    assert session.sent == []


def test_sampling_request_travels_with_the_tool_call():
    session = _Session(can_sample=True)
    assert run(SamplingLLM(session, 7).complete("sys", "user")) == "SELECT 1"
    assert session.sent[0]["related_request_id"] == 7
