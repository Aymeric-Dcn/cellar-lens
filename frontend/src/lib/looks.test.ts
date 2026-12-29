import { expect, it } from "vitest";
import type { Bottle } from "../types";
import { commonColour, wineLooks } from "./looks";

it("takes the colour most bottles have, give or take a shade", () => {
  expect(commonColour(["#1f2f66", "#8c1f35", "#8e2036", "#8a1e33"])).toBe("#8c1f35");
  expect(commonColour(["#000000", "#ffffff", "#ffffff"])).toBe("#ffffff");
  expect(commonColour([])).toBeUndefined();
});

it("gives every bottle of a wine the same look", () => {
  const bottle = (wine_id: number | null, look: Bottle["look"]) => ({ wine_id, look, opened_at: null }) as Bottle;
  const looks = wineLooks([
    bottle(1, { capsule: "#aa0000", glass: "#111111" }), bottle(1, { capsule: "#aa0000" }),
    bottle(1, { capsule: "#0000aa" }), bottle(1, {}), bottle(null, { capsule: "#00aa00" }),
  ]);
  expect([...looks]).toEqual([[1, { capsule: "#aa0000", glass: "#111111" }]]);
});
