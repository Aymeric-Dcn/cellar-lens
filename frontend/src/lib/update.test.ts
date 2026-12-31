import { expect, it } from "vitest";
import { entryOf } from "./update";

it("finds the script a page starts with", () => {
  expect(entryOf('<head><script type="module" crossorigin src="/assets/index-a1.js"></script></head>')).toBe("/assets/index-a1.js");
  expect(entryOf("<p>Bad gateway</p>")).toBeNull();
});
