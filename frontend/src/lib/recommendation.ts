import { useEffect, useState } from "react";
import { api } from "../api";
import { errorText, useI18n } from "../i18n";
import type { Cellar, Recommendation, RecommendIn } from "../types";

/** Asked again when the question or the cellar changes. Null asks nothing. */
export function useRecommendation(query: RecommendIn | null, cellar: Cellar | null) {
  const { t } = useI18n();
  const [result, setResult] = useState<Recommendation | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!query || !cellar) return;
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const answer = await api.recommend(query);
        if (current) {
          setResult(answer);
          setError("");
        }
      } catch (e) {
        if (current) setError(errorText(t, e));
      }
    }, 450);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, cellar, t]);
  return { result, error };
}
