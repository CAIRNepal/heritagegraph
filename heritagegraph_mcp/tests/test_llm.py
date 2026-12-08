"""Model providers against mocked APIs: every failure is LLMUnavailable."""

import asyncio

import httpx
import pytest

from heritagegraph_mcp.llm import AnthropicLLM, LLMUnavailable, OpenAICompatibleLLM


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
