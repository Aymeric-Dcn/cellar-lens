import { useI18n } from "../i18n";
import { rackSize } from "../lib/rack";
import { axes, type Zone } from "../lib/zones";
import type { Rack } from "../types";
import { Choices, Sheet } from "./ui";

/** Metres: a bottle lying behind the front of the rack, and the air around the drawing. */
const DEEP = 0.34;
const EDGE = 0.06;

/** The rack from the ceiling, as a rectangle behind its front. */
function outline(rack: Rack) {
  const { along, front } = axes(rack);
  const half = rackSize(rack).width / 2000 - 0.012;
  const at = (a: number, f: number) => ({ x: rack.x + along.x * a - front.x * f, z: rack.z + along.z * a - front.z * f });
  return { corners: [at(-half, 0), at(half, 0), at(half, DEEP), at(-half, DEEP)], middle: at(0, DEEP / 2) };
}

/** Where to go: the cellar from above, then every rack by its name. */
export function PlanSheet({
  places, place, zones, counts, facing, onPlace, onGo, onAdd, onClose,
}: {
  /** Every cellar, by name. The main one has none. */
  places: string[];
  place: string;
  zones: Zone[];
  /** Bottles in each rack. */
  counts: Map<number, number>;
  facing: number | null;
  onPlace: (place: string) => void;
  onGo: (rackId: number) => void;
  onAdd: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const count = (rack: Rack) => counts.get(rack.id) ?? 0;
  const total = (zone: Zone) => [zone.main, ...zone.others].reduce((sum, r) => sum + count(r), 0);
  const drawn = zones.map((zone) => ({ zone, ...outline(zone.main) }));
  const xs = drawn.flatMap((d) => d.corners.map((c) => c.x));
  const zs = drawn.flatMap((d) => d.corners.map((c) => c.z));
  const [left, top] = [Math.min(...xs) - EDGE, Math.min(...zs) - EDGE];
  const box = `${left} ${top} ${Math.max(...xs) + EDGE - left} ${Math.max(...zs) + EDGE - top}`;
  const row = (rack: Rack, inner: boolean) => (
    <button key={rack.id} className={inner ? "plan-row inner" : "plan-row"} aria-pressed={rack.id === facing} onClick={() => onGo(rack.id)}>
      <span>{rack.name}</span>
      <small>{count(rack) ? t.bottleCount(count(rack)) : t.noBottle}</small>
    </button>
  );
  return (
    <Sheet title={t.plan} onClose={onClose} tall>
      {places.length > 1 && (
        <Choices label={t.places} options={places.map((p) => ({ value: p, label: p || t.mainPlace }))} value={place} onChange={onPlace} />
      )}
      {/* One wall alone says nothing from above: its shelves are all at the same spot. */}
      {zones.length > 1 && (
        <>
          <p className="hint">{t.planHint}</p>
          <svg className="plan" viewBox={box} role="group" aria-label={t.plan}>
            {drawn.map(({ zone, corners, middle }) => (
              <g
                key={zone.main.id}
                role="button"
                tabIndex={0}
                aria-label={`${zone.main.name}, ${t.bottleCount(total(zone))}`}
                className={[zone.main, ...zone.others].some((r) => r.id === facing) ? "here" : undefined}
                onClick={() => onGo(zone.main.id)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" && e.key !== " ") return;
                  e.preventDefault();
                  onGo(zone.main.id);
                }}
              >
                <polygon className={total(zone) ? undefined : "bare"} points={corners.map((c) => `${c.x},${c.z}`).join(" ")} />
                {total(zone) > 0 && <text x={middle.x} y={middle.z}>{total(zone)}</text>}
              </g>
            ))}
          </svg>
        </>
      )}
      <div className="plan-list">
        {zones.map((zone) =>
          zones.length === 1 ? (
            [zone.main, ...zone.others].sort((a, b) => b.y - a.y || a.id - b.id).map((r) => row(r, false))
          ) : (
            <div key={zone.main.id}>
              {row(zone.main, false)}
              {zone.others.map((r) => row(r, true))}
            </div>
          ),
        )}
      </div>
      <button onClick={onAdd}>{t.addRack}</button>
    </Sheet>
  );
}
