import { AR } from "js-aruco2";
import { useMemo } from "react";
import { useI18n } from "../i18n";
import { markerId, markerMargin } from "../lib/rack";
import { DICTIONARY } from "../lib/tracker";
import type { Rack } from "../types";

/** The four markers of a rack, at their real size on paper. */
export function MarkerPrint({ rack, onClose }: { rack: Rack; onClose: () => void }) {
  const { t } = useI18n();
  const markers = useMemo(() => {
    const dictionary = new AR.Dictionary(DICTIONARY);
    return [0, 1, 2, 3].map((corner) => {
      // Without crisp edges, printers leave hairlines between the white cells.
      const svg = dictionary
        .generateSVG(markerId(rack.id, corner))
        .replace("<svg ", '<svg shape-rendering="crispEdges" ');
      return `data:image/svg+xml,${encodeURIComponent(svg)}`;
    });
  }, [rack.id]);
  // The drawing includes the white margin on each side.
  const paper = `${rack.marker_mm + 2 * markerMargin(rack.marker_mm)}mm`;
  const captions = [t.corner0, t.corner1, t.corner2, t.corner3];
  return (
    <main className="print">
      <h1>{t.markersTitle(rack.name)}</h1>
      <p>{t.markersHint}</p>
      <p>{t.markersCheck(rack.marker_mm)}</p>
      <div className="markers">
        {markers.map((src, i) => (
          <figure key={src}>
            <img src={src} alt="" style={{ width: paper, height: paper }} />
            <figcaption>{captions[i]}</figcaption>
          </figure>
        ))}
      </div>
      <div className="no-print actions">
        <button className="primary" onClick={() => print()}>{t.print}</button>
        <button onClick={onClose}>{t.back}</button>
      </div>
    </main>
  );
}
