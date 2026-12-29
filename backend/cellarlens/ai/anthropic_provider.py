"""Claude, through the Anthropic API."""

import base64

import anthropic
from pydantic import BaseModel, ValidationError

from .base import (
    DISH_PROMPT,
    LABEL_PROMPT,
    PRICE_READ_PROMPT,
    PRICE_SEARCH_PROMPT,
    AIError,
    DishStyles,
    LabelReading,
    PriceReading,
    Value,
)

WEB_SEARCH = {
    "type": "web_search_20250305",
    "name": "web_search",
    "max_uses": 3,
    "user_location": {"type": "approximate", "country": "FR"},
}
MAX_PAUSES = 3


class AnthropicProvider:
    name = "anthropic"
    can_value = True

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

    def value(self, wine: str) -> Value | None:
        """Search first, then read the notes: cited answers cannot follow a schema."""
        notes, sources = self._search(PRICE_SEARCH_PROMPT.format(wine=wine))
        if not notes:
            return None
        prompt = PRICE_READ_PROMPT.format(wine=wine, notes=notes)
        reading = self._ask([{"type": "text", "text": prompt}], PriceReading)
        return Value(reading.low, reading.high, sources) if reading.found else None

    def _search(self, question: str) -> tuple[str, list[dict[str, str]]]:
        messages = [{"role": "user", "content": question}]
        texts: list[str] = []
        pages: dict[str, str] = {}
        for _ in range(MAX_PAUSES + 1):
            try:
                response = self.client.messages.create(
                    model=self.model, max_tokens=2048, messages=messages, tools=[WEB_SEARCH]
                )
            except anthropic.APIError as error:
                raise AIError(str(error)) from error
            for block in response.content:
                if block.type != "text":
                    continue
                texts.append(block.text)
                for citation in block.citations or []:
                    url = getattr(citation, "url", None) or ""
                    if url.startswith("https://"):
                        pages.setdefault(url, getattr(citation, "title", None) or url)
            if response.stop_reason != "pause_turn":
                break
            # A long search pauses: sending the answer back resumes it.
            messages = [*messages, {"role": "assistant", "content": response.content}]
        sources = [{"url": url, "title": title[:120]} for url, title in pages.items()]
        return "".join(texts).strip(), sources[:4]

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
