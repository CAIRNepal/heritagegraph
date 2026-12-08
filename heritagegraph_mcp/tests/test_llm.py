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
