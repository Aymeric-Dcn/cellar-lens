"""Settings, read from the environment or a .env file."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    data_dir: Path = Path("data")
    static_dir: Path = Path("frontend/dist")
    cellar_password: str = ""
    keep_above: float = 40.0

    ai_provider: Literal["auto", "anthropic", "ollama", "none"] = "auto"
    anthropic_api_key: str = ""
    anthropic_model: str = "claude-haiku-5-5"
    ollama_url: str = ""
    ollama_model: str = "qwen3-vl:4b"


@lru_cache
def get_settings() -> Settings:
    return Settings()
