"""Claude, through the Anthropic API."""

import base64

import anthropic
from pydantic import BaseModel, ValidationError

from .base import DISH_PROMPT, LABEL_PROMPT, AIError, DishStyles, LabelReading


class AnthropicProvider:
    name = "anthropic"

    def __init__(self, api_key: str, model: str, client: anthropic.Anthropic | None = None):
        self.model = model
        self.client = client or anthropic.Anthropic(api_key=api_key, timeout=60, max_retries=2)

    def read_label(self, photos: list[bytes]) -> LabelReading:
        content = [
            {
                "type": "image",
                "source": {
                    "type": "base64",
                    "media_type": "image/jpeg",
                    "data": base64.standard_b64encode(photo).decode(),
                },
            }
            for photo in photos
        ]
        return self._ask([*content, {"type": "text", "text": LABEL_PROMPT}], LabelReading)

    def describe_dish(self, dish: str) -> DishStyles:
        return self._ask([{"type": "text", "text": DISH_PROMPT.format(dish=dish)}], DishStyles)

    def _ask[T: BaseModel](self, content: list[dict], answer: type[T]) -> T:
        try:
            response = self.client.messages.parse(
                model=self.model,
                max_tokens=4096,
                messages=[{"role": "user", "content": content}],
                output_format=answer,
            )
        except (anthropic.APIError, ValidationError) as error:
            raise AIError(str(error)) from error
        if response.parsed_output is None:
            raise AIError(f"No usable answer (stop reason: {response.stop_reason})")
        return response.parsed_output
