from ..config import Settings
from .anthropic_provider import AnthropicProvider
from .base import AIProvider
from .ollama_provider import OllamaProvider


def make_provider(settings: Settings) -> AIProvider | None:
    choice = settings.ai_provider
    if choice == "auto":
        if settings.anthropic_api_key:
            choice = "anthropic"
        elif settings.ollama_url:
            choice = "ollama"
        else:
            choice = "none"
    if choice == "anthropic":
        if not settings.anthropic_api_key:
            raise RuntimeError("AI_PROVIDER=anthropic needs ANTHROPIC_API_KEY")
        return AnthropicProvider(settings.anthropic_api_key, settings.anthropic_model)
    if choice == "ollama":
        url = settings.ollama_url or "http://localhost:11434"
        return OllamaProvider(url, settings.ollama_model)
    return None
