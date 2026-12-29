import { expect, it } from "vitest";
import { ageIn } from "./age";

it("tells how old a wine drinks in a given year", () => {
  const years = { drink_from: 2022, peak_from: 2025, peak_to: 2030, drink_to: 2035 };
  expect([2023, 2024, 2025, 2030, 2031, 2040].map((y) => ageIn(y, years))).toEqual(["young", "young", "mature", "mature", "old", "old"]);
});
