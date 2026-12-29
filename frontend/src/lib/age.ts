import type { Age, Years } from "../types";

export const AGES: Age[] = ["young", "mature", "old"];

export const ageIn = (year: number, { peak_from, peak_to }: Years): Age => (year < peak_from ? "young" : year <= peak_to ? "mature" : "old");
