"""Both providers are tested against fake servers: no key, no network."""

import json

import anthropic
import httpx
import httpx2
import pytest
from cellarlens.ai.anthropic_provider import AnthropicProvider
from cellarlens.ai.base import AIError
from cellarlens.ai.factory import make_provider
from cellarlens.ai.ollama_provider import OllamaProvider
from cellarlens.config import Settings

LABEL = {
    "is_wine_label": True,
    "producer": "Domaine Tempier",
    "name": "Bandol",
    "appellation": "Bandol",
    "region": "Provence",
    "country": "France",
    "town": "Le Castellet",
    "vintage": 2019,
    "colour": "red",
    "grapes": ["Mourvèdre"],
    "ageing_min_years": 5,
    "ageing_max_years": 20,
    "confidence": "high",
    "corners": [100, 200, 900, 200, 900, 800, 100, 800],
}


def claude(handler):
    client = anthropic.Anthropic(
        api_key="test",
        max_retries=0,
        http_client=httpx2.Client(transport=httpx2.MockTransport(handler)),
    )
    return AnthropicProvider("test", "claude-haiku-5-5", client)


def ollama(handler):
    client = httpx.Client(base_url="http://ollama", transport=httpx.MockTransport(handler))
    return OllamaProvider("http://ollama", "vision", client)


def test_claude_sends_the_photo_and_a_schema():
    seen = {}

    def handler(request):
        seen.update(json.loads(request.content))
        return httpx2.Response(
            200,
            json={
                "id": "msg_1",
                "type": "message",
                "role": "assistant",
                "model": "claude-haiku-5-5",
                "content": [{"type": "text", "text": json.dumps(LABEL)}],
                "stop_reason": "end_turn",
                "stop_sequence": None,
                "usage": {"input_tokens": 1, "output_tokens": 1},
            },
        )

    reading = claude(handler).read_label([b"jpeg"])
    assert reading.vintage == 2019
    assert seen["messages"][0]["content"][0]["type"] == "image"
    assert seen["output_config"]["format"]["type"] == "json_schema"


def test_claude_errors_become_ai_errors():
    def handler(_request):
        return httpx2.Response(
            529, json={"type": "error", "error": {"type": "overloaded_error", "message": "busy"}}
        )

    with pytest.raises(AIError):
        claude(handler).read_label([b"jpeg"])


def test_ollama_round_trip():
    seen = {}

    def handler(request):
        seen.update(json.loads(request.content))
        return httpx.Response(200, json={"message": {"content": json.dumps(LABEL)}})

    assert ollama(handler).read_label([b"jpeg"]).producer == "Domaine Tempier"
    assert seen["messages"][0]["images"] == ["anBlZw=="]
    assert seen["format"]["type"] == "object"


@pytest.mark.parametrize("content", ["not json", '{"producer": "only"}'])
def test_ollama_rubbish_becomes_an_ai_error(content):
    def handler(_request):
        return httpx.Response(200, json={"message": {"content": content}})

    with pytest.raises(AIError):
        ollama(handler).read_label([b"jpeg"])


def test_provider_selection():
    def pick(**values):
        provider = make_provider(Settings(_env_file=None, **values))
        return provider and provider.name

    blank = {"anthropic_api_key": "", "ollama_url": ""}
    assert pick(**blank) is None
    assert pick(**{**blank, "anthropic_api_key": "k"}) == "anthropic"
    assert pick(**{**blank, "ollama_url": "http://pi:11434"}) == "ollama"
    assert pick(**{**blank, "anthropic_api_key": "k", "ai_provider": "none"}) is None
    with pytest.raises(RuntimeError):
        pick(**blank, ai_provider="anthropic")
