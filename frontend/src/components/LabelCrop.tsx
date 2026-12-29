import { type PointerEvent, useState } from "react";
import { api } from "../api";
import { useI18n } from "../i18n";
import type { Quad } from "../types";

const MIDDLE: Quad = [[0.25, 0.3], [0.75, 0.3], [0.75, 0.7], [0.25, 0.7]];

/** Four handles over the photo, for the labels the AI cannot find or cuts badly. */
export function LabelCrop({
  photoId, initial, busy, onSave,
}: {
  photoId: number;
  initial: Quad | null;
  busy: boolean;
  onSave: (quad: Quad) => void;
}) {
  const { t } = useI18n();
  const [quad, setQuad] = useState<Quad>(initial ?? MIDDLE);

  const drag = (i: number) => (event: PointerEvent<SVGCircleElement>) => {
    if (event.type === "pointerdown") event.currentTarget.setPointerCapture(event.pointerId);
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const box = event.currentTarget.ownerSVGElement!.getBoundingClientRect();
    const inside = (v: number) => Math.min(1, Math.max(0, v));
    const at: [number, number] = [
      inside((event.clientX - box.left) / box.width), inside((event.clientY - box.top) / box.height),
    ];
    setQuad((all) => all.map((p, j) => (j === i ? at : p)));
  };
  const percent = (v: number) => `${v * 100}%`;
  return (
    <>
      <p className="hint">{t.cutHint}</p>
      <div className="crop">
        <img src={api.photoUrl(photoId)} alt={t.labelPhoto} />
        <svg>
          {quad.map((p, i) => {
            const next = quad[(i + 1) % 4];
            return (
              <line
                key={i} className={i ? "" : "top"}
                x1={percent(p[0])} y1={percent(p[1])} x2={percent(next[0])} y2={percent(next[1])}
              />
            );
          })}
          {quad.map((p, i) => (
            <circle
              key={i} cx={percent(p[0])} cy={percent(p[1])} r={18}
              onPointerDown={drag(i)} onPointerMove={drag(i)}
            />
          ))}
        </svg>
      </div>
      <div className="actions">
        <button type="button" onClick={() => setQuad(([first, ...others]) => [...others, first])}>{t.turn}</button>
        <button className="primary" disabled={busy} onClick={() => onSave(quad)}>{t.cutting}</button>
      </div>
    </>
  );
}
