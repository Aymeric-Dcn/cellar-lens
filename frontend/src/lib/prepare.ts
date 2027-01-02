/** Ask the service worker to keep everything the cellar shows, before going down where there is no signal. */
import { useEffect, useState } from "react";
import { api } from "../api";
import type { Cellar } from "../types";

/** How many things are still to fetch, "partly" if some could not be, or null where nothing can be kept. */
export type Readiness = number | "partly" | null;

/** Small and useful first: the labels on the bottles, then whole photos, then the scan. */
export function picturesOf({ wines, bottles, room }: Cellar): string[] {
  const readings = new Set(bottles.flatMap((b) => b.reading_id ?? []));
  return [
    ...wines.flatMap((w) => (w.label ? [api.labelUrl(w.label)] : [])),
    ...Object.entries(room?.surfaces ?? {}).map(([name, version]) => api.surfaceUrl(name, version)),
    ...[...readings].map((id) => api.readingUrl(id)),
    ...[...wines, ...bottles].flatMap((x) => x.photo_ids.map(api.photoUrl)),
    ...(room?.scan ? [api.scanUrl(room.scan)] : []),
  ];
}

/** Runs again when pictures change, and once per launch for the notes. */
export function usePrepared(cellar: Cellar | null, online: boolean, lang: string): Readiness {
  const [ready, setReady] = useState<Readiness>(null);
  const pictures = cellar && online ? picturesOf(cellar).join("\n") : "";
  const wines = cellar && online ? cellar.wines.map((w) => w.id).join() : "";
  useEffect(() => {
    const workers = navigator.serviceWorker;
    if (!import.meta.env.PROD || !workers || !online || !cellar) return;
    const listen = ({ data }: MessageEvent) => {
      if (data?.kind === "prepared") setReady(data.left || (data.failed ? "partly" : 0));
    };
    workers.addEventListener("message", listen);
    // The very first visit asked for these before the service worker was there to keep them.
    const notes = ["/api/session", "/api/cellar", ...cellar.wines.flatMap((w) => [`/api/wines/${w.id}/tasting?lang=${lang}`, `/api/wines/${w.id}/dishes`])];
    workers.ready.then((r) => r.active?.postMessage({ kind: "prepare", pictures: pictures.split("\n").filter(Boolean), notes }));
    return () => workers.removeEventListener("message", listen);
  }, [pictures, wines, lang, online]);
  return ready;
}
