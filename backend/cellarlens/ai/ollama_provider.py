"""A local vision model served by Ollama. Free, and photos stay at home."""

import base64
import json

import httpx
from pydantic import BaseModel, ValidationError

from .base import (
    COMPARE_PROMPT,
    DISH_PROMPT,
    LABEL_PROMPT,
    PLACE_PROMPT,
    TASTING_PROMPT,
    AIError,
    Comparison,
    DishStyles,
    Find,
    LabelPlace,
    LabelReading,
    Tasting,
    Value,
    to_quad,
)


class OllamaProvider:
    name = "ollama"
    can_value = False

    def __init__(self, url: str, model: str, client: httpx.Client | None = None):
        self.model = model
        # The first call loads the model in memory, which can take minutes.
        self.client = client or httpx.Client(base_url=url, timeout=300)

    def read_label(self, photos: list[bytes]) -> LabelReading:
        images = [base64.b64encode(photo).decode() for photo in photos]
        return self._ask(LABEL_PROMPT, LabelReading, images)

    def compare(self, photos: list[bytes], first: str, second: str) -> Comparison:
        images = [base64.b64encode(photo).decode() for photo in photos]
        return self._ask(COMPARE_PROMPT.format(first=first, second=second), Comparison, images)

    def find_label(self, photo: bytes) -> list[list[float]] | None:
        images = [base64.b64encode(photo).decode()]
        return to_quad(self._ask(PLACE_PROMPT, LabelPlace, images).corners)

    def describe_dish(self, dish: str) -> DishStyles:
        return self._ask(DISH_PROMPT.format(dish=dish), DishStyles)

    def taste(self, wine: str, details: str, peak: tuple[int, int], language: str) -> Tasting:
        prompt = TASTING_PROMPT.format(
            wine=wine, details=details, peak_from=peak[0], peak_to=peak[1], language=language
        )
        return self._ask(prompt, Tasting)

    def value(self, wine: str) -> Value | None:
        raise AIError("A local model cannot look up prices")

    def discover(
        self, wine: str, details: str, owned: list[str]
    ) -> list[tuple[Find, dict[str, str]]]:
        raise AIError("A local model cannot search for wines")

    def _ask[T: BaseModel](
        self, prompt: str, answer: type[T], images: list[str] | None = None
    ) -> T:
        schema = answer.model_json_schema()
        # Small models follow the schema better when they can also read it.
        message = {"role": "user", "content": f"{prompt}\n\nJSON schema:\n{json.dumps(schema)}"}
        if images:
            message["images"] = images
        try:
            response = self.client.post(
                "/api/chat",
                json={
                    "model": self.model,
                    "messages": [message],
                    "format": schema,
                    "stream": False,
                    "options": {"temperature": 0},
                },
            )
            response.raise_for_status()
            return answer.model_validate_json(response.json()["message"]["content"])
        except (httpx.HTTPError, ValidationError, KeyError, ValueError) as error:
            raise AIError(str(error)) from error
