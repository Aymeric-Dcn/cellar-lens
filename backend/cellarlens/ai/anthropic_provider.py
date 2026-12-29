"""Claude, through the Anthropic API."""

import base64

import anthropic
from pydantic import BaseModel, ValidationError

from .base import (
    COMPARE_PROMPT,
    DISCOVER_READ_PROMPT,
    DISCOVER_SEARCH_PROMPT,
    DISH_PROMPT,
    LABEL_PROMPT,
    PLACE_PROMPT,
    PRICE_READ_PROMPT,
    PRICE_SEARCH_PROMPT,
    TASTING_PROMPT,
    AIError,
    Comparison,
    DishStyles,
    Find,
    Finds,
    LabelPlace,
    LabelReading,
    PriceReading,
    Tasting,
    Value,
    to_quad,
)

WEB_SEARCH = {
    "type": "web_search_20250305",
    "name": "web_search",
    "max_uses": 3,
    "user_location": {"type": "approximate", "country": "FR"},
}
MAX_PAUSES = 3


def _picture(photo: bytes) -> dict:
    data = base64.standard_b64encode(photo).decode()
    return {
        "type": "image",
        "source": {"type": "base64", "media_type": "image/jpeg", "data": data},
    }


class AnthropicProvider:
    name = "anthropic"
    can_value = True

    def __init__(self, api_key: str, model: str, client: anthropic.Anthropic | None = None):
        self.model = model
        self.client = client or anthropic.Anthropic(api_key=api_key, timeout=60, max_retries=2)

    def read_label(self, photos: list[bytes]) -> LabelReading:
        content = [_picture(photo) for photo in photos]
        return self._ask([*content, {"type": "text", "text": LABEL_PROMPT}], LabelReading)

    def compare(self, photos: list[bytes], first: str, second: str) -> Comparison:
        text = COMPARE_PROMPT.format(first=first, second=second)
        return self._ask([*map(_picture, photos), {"type": "text", "text": text}], Comparison)

    def find_label(self, photo: bytes) -> list[list[float]] | None:
        content = [_picture(photo), {"type": "text", "text": PLACE_PROMPT}]
        return to_quad(self._ask(content, LabelPlace).corners)

    def describe_dish(self, dish: str) -> DishStyles:
        return self._ask([{"type": "text", "text": DISH_PROMPT.format(dish=dish)}], DishStyles)

    def taste(self, wine: str, details: str, peak: tuple[int, int], language: str) -> Tasting:
        prompt = TASTING_PROMPT.format(
            wine=wine, details=details, peak_from=peak[0], peak_to=peak[1], language=language
        )
        return self._ask([{"type": "text", "text": prompt}], Tasting)

    def value(self, wine: str) -> Value | None:
        """Search first, then read the notes: cited answers cannot follow a schema."""
        notes, sources = self._search(PRICE_SEARCH_PROMPT.format(wine=wine))
        if not notes:
            return None
        prompt = PRICE_READ_PROMPT.format(wine=wine, notes=notes)
        reading = self._ask([{"type": "text", "text": prompt}], PriceReading)
        low, high = (reading.low, reading.high) if reading.found else (None, None)
        return Value(
            low, high, sources[:4], reading.grapes, reading.region, reading.country, reading.town
        )

    def discover(
        self, wine: str, details: str, owned: list[str]
    ) -> list[tuple[Find, dict[str, str]]]:
        question = DISCOVER_SEARCH_PROMPT.format(
            wine=wine, details=details, owned="\n".join(owned) or "(none)"
        )
        notes, sources = self._search(question, marks=True)
        if not sources:
            return []
        prompt = DISCOVER_READ_PROMPT.format(wine=wine, notes=notes)
        wines = self._ask([{"type": "text", "text": prompt}], Finds).wines
        return [(w, sources[w.page - 1]) for w in wines if 1 <= w.page <= len(sources)]

    def _search(self, question: str, marks: bool = False) -> tuple[str, list[dict[str, str]]]:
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
                cited = []
                for citation in block.citations or []:
                    url = getattr(citation, "url", None) or ""
                    if url.startswith("https://"):
                        pages.setdefault(url, getattr(citation, "title", None) or url)
                        cited.append(list(pages).index(url) + 1)
                tail = "".join(f" [page {n}]" for n in dict.fromkeys(cited)) if marks else ""
                texts.append(block.text + tail)
            if response.stop_reason != "pause_turn":
                break
            # A long search pauses: sending the answer back resumes it.
            messages = [*messages, {"role": "assistant", "content": response.content}]
        sources = [{"url": url, "title": title[:120]} for url, title in pages.items()]
        return "".join(texts).strip(), sources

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
