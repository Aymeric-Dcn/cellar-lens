import { useState } from "react";
import type { Column } from "../lib/insights";

/** Bottles per year or per price. Touching a column tells its number. */
export function Columns({ data, unit, every = 1, best }: { data: Column[]; unit: (n: number) => string; every?: number; best?: string }) {
  const [picked, setPicked] = useState<string | null>(null);
  const top = Math.max(1, ...data.map((c) => c.value));
  const shown = data.find((c) => c.label === picked) ?? data.find((c) => c.label === best) ?? data.reduce((a, b) => (b.value > a.value ? b : a), data[0]);
  if (!data.length) return null;
  return (
    <div className="columns">
      <p aria-live="polite"><strong>{shown.label}</strong> {unit(shown.value)}</p>
      <div role="group">
        {data.map((c) => (
          <button
            key={c.label}
            aria-label={`${c.label}, ${unit(c.value)}`}
            aria-pressed={c.label === shown.label}
            onClick={() => setPicked(c.label)}
            onPointerEnter={(e) => e.pointerType === "mouse" && setPicked(c.label)}
          >
            <b style={{ height: `${(c.value / top) * 100}%` }} />
          </button>
        ))}
      </div>
      <div className="column-names" aria-hidden="true">
        {data.map((c, i) => <span key={c.label}>{i % every === 0 ? c.label : ""}</span>)}
      </div>
    </div>
  );
}
