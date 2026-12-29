import { type PointerEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../i18n";
import { type Box, type Callout, layoutCallouts, nearestOn } from "../lib/callouts";
import { apply, findHomography, invert, type Matrix3, multiply, type Point } from "../lib/homography";
import { rackSize, slotAt, slotCentre } from "../lib/rack";
import { Tracker } from "../lib/tracker";
import type { Bottle, Cellar, Rack, Wine } from "../types";
import type { Selection } from "./CellarView";
import { Choices, wineSubtitle, wineTitle } from "./ui";

/** Big enough to read a 5 cm marker across a cellar, small enough to stay fluid. */
const FRAME_SIDE = 1280;
const MAX_FPS = 20;
const MAX_TAGS = 8;

interface View {
  rack: Rack;
  /** Millimetres on the rack to pixels on the screen. */
  toScreen: Matrix3;
  markers: number;
}
interface Size {
  width: number;
  height: number;
}
type Target = { bottle: Bottle; wine: Wine };

/** The camera image fills the screen and overflows on one axis ("cover"). */
function coverMatrix(frame: Size, screen: Size): Matrix3 {
  const k = Math.max(screen.width / frame.width, screen.height / frame.height);
  return [k, 0, (screen.width - frame.width * k) / 2, 0, k, (screen.height - frame.height * k) / 2, 0, 0, 1];
}

export function CameraView({
  cellar, chosen, onSelect,
}: {
  cellar: Cellar;
  /** Bottles picked in "Choose". */
  chosen: number[];
  onSelect: (selection: Selection) => void;
}) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [state, setState] = useState<"off" | "on" | "frozen">("off");
  const [problem, setProblem] = useState("");
  const [size, setSize] = useState<Size>({ width: 1, height: 1 });
  const [views, setViews] = useState<View[]>([]);
  const [still, setStill] = useState("");
  const [show, setShow] = useState<"chosen" | "soon">(chosen.length ? "chosen" : "soon");

  const targets = useMemo<Target[]>(() => {
    const wines = new Map(cellar.wines.map((w) => [w.id, w]));
    return cellar.bottles.flatMap((bottle) => {
      const wine = wines.get(bottle.wine_id ?? -1);
      if (!wine || bottle.opened_at || bottle.empty || bottle.rack_id === null) return [];
      const wanted = show === "chosen" ? chosen.includes(bottle.id) : wine.status === "drink_soon";
      return wanted ? [{ bottle, wine }] : [];
    }).slice(0, MAX_TAGS);
  }, [cellar, chosen, show]);

  const stop = useCallback(() => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  }, []);

  const start = useCallback(async () => {
    setProblem("");
    if (!navigator.mediaDevices) {
      setProblem(t.cameraInsecure);
      return;
    }
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      if (!video.current) {
        // The user left the screen while the permission prompt was open.
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      stop();
      stream.current = media;
      video.current.srcObject = media;
      await video.current.play();
      setViews([]);
      setState("on");
    } catch (e) {
      const name = (e as DOMException).name;
      if (name === "AbortError") return;
      setProblem(name === "NotFoundError" ? t.cameraNone : t.cameraDenied);
    }
  }, [stop, t]);

  useEffect(() => stop, [stop]);
  useEffect(() => {
    const observer = new ResizeObserver(([e]) => setSize({ width: e.contentRect.width, height: e.contentRect.height }));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (state !== "on") return;
    const tracker = new Tracker();
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    let last = 0;
    let handle = requestAnimationFrame(function loop(now) {
      handle = requestAnimationFrame(loop);
      const source = video.current;
      if (!source?.videoWidth || now - last < 1000 / MAX_FPS) return;
      last = now;
      const k = Math.min(1, FRAME_SIDE / Math.max(source.videoWidth, source.videoHeight));
      const width = Math.round(source.videoWidth * k);
      const height = Math.round(source.videoHeight * k);
      if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
      context.drawImage(source, 0, 0, width, height);
      const cover = coverMatrix(canvas, size);
      const found = tracker.update(context.getImageData(0, 0, width, height), cellar.racks, now);
      setViews(found.map((f) => ({ rack: f.rack, markers: f.markers, toScreen: multiply(cover, f.toFrame) })));
    });
    return () => cancelAnimationFrame(handle);
  }, [state, cellar.racks, size]);

  useEffect(() => {
    if (state !== "on" || !("wakeLock" in navigator)) return;
    const lock = navigator.wakeLock.request("screen").catch(() => null);
    return () => void lock.then((l) => l?.release());
  }, [state]);

  function freeze() {
    const source = video.current!;
    const canvas = document.createElement("canvas");
    Object.assign(canvas, { width: source.videoWidth, height: source.videoHeight });
    canvas.getContext("2d")!.drawImage(source, 0, 0);
    setStill(canvas.toDataURL("image/jpeg", 0.85));
    stop();
    setState("frozen");
  }

  function identify(event: PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const tap = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    for (const { rack, toScreen } of views) {
      const back = invert(toScreen);
      const slot = back && slotAt(rack, apply(back, tap));
      if (!slot) continue;
      const here = cellar.bottles.find(
        (b) => !b.opened_at && b.rack_id === rack.id && b.row === slot.row && b.col === slot.col,
      );
      onSelect({ slot, bottleId: here?.id ?? null });
      return;
    }
  }

  const missing = views.length > 0 && !targets.some((x) => views.some((v) => v.rack.id === x.bottle.rack_id));
  let hint: ReactNode = t.tapBottle;
  if (state === "frozen") hint = t.freezeHint;
  else if (!views.length) hint = t.aim;
  else if (missing && targets.length) hint = t.nothingHere(views[0].rack.name);
  else if (views.every((v) => v.markers < 2)) hint = t.oneMarker;

  return (
    <div className="camera" ref={box}>
      <video ref={video} playsInline muted hidden={state !== "on"} />
      {state === "frozen" && <img className="still" src={still} alt="" />}
      {state !== "off" && (
        <svg className="overlay" width={size.width} height={size.height} onPointerUp={identify}>
          <Overlay views={views} targets={targets} size={size} />
        </svg>
      )}
      {state === "frozen" && <Corners racks={cellar.racks} size={size} onView={setViews} />}
      {state === "off" ? (
        <div className="welcome">
          <h1>{cellar.racks.length ? t.findCamera : t.noRacks}</h1>
          <p>{problem || (cellar.racks.length ? t.aim : t.noRacksHint)}</p>
          {cellar.racks.length > 0 && <button className="primary" onClick={start}>{t.cameraStart}</button>}
        </div>
      ) : (
        <>
          <div className="camera-top">
            {chosen.length > 0 && (
              <Choices
                label={t.showing}
                options={[{ value: "chosen" as const, label: t.selection }, { value: "soon" as const, label: t.soonest }]}
                value={show}
                onChange={setShow}
              />
            )}
            <p role="status">{hint}</p>
          </div>
          <div className="camera-bottom">
            {state === "on" ? <button onClick={freeze}>{t.freeze}</button> : <button onClick={start}>{t.live}</button>}
          </div>
        </>
      )}
    </div>
  );
}

const CIRCLE = Array.from({ length: 28 }, (_, i) => {
  const angle = (i / 28) * Math.PI * 2;
  return { x: Math.cos(angle), y: Math.sin(angle) };
});

/** Everything goes dark except the bottles to take, each tied to its name. */
function Overlay({ views, targets, size }: { views: View[]; targets: Target[]; size: Size }) {
  const previous = useRef<Callout[]>([]);
  const rings = targets.flatMap(({ bottle, wine }) => {
    const view = views.find((v) => v.rack.id === bottle.rack_id);
    if (!view) return [];
    const { rack, toScreen } = view;
    const centre = slotCentre(rack, bottle.row!, bottle.col!);
    const radius = Math.min(rack.slot_w_mm, rack.slot_h_mm) * 0.46;
    const outline = CIRCLE.map((c) => apply(toScreen, { x: centre.x + c.x * radius, y: centre.y + c.y * radius }));
    const anchor = apply(toScreen, centre);
    const visible = anchor.x > 0 && anchor.y > 0 && anchor.x < size.width && anchor.y < size.height;
    if (!visible || outline.some((p) => !Number.isFinite(p.x + p.y))) return [];
    const path = `M${outline.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("L")}Z`;
    const reach = Math.max(...outline.map((p) => distance(p, anchor)));
    return [{ id: bottle.id, wine, anchor, radius: reach, outline, path }];
  });
  if (!rings.length) return null;
  const tag = { width: Math.min(176, size.width * 0.44), height: 46 };
  const area = { x: 8, y: 112, width: size.width - 16, height: Math.max(tag.height, size.height - 112 - 140) };
  const tags = layoutCallouts(rings, area, tag, views.map(outlineBox), previous.current);
  previous.current = tags;
  const pairs = tags.map((box) => ({ box, ring: rings.find((r) => r.id === box.id)! }));
  return (
    <>
      <path className="shade" fillRule="evenodd" d={`M0 0H${size.width}V${size.height}H0Z${rings.map((r) => r.path).join("")}`} />
      {pairs.map(({ box, ring }) => {
        const end = nearestOn(box, ring.anchor);
        const near = ring.outline.reduce((a, b) => (distance(a, end) < distance(b, end) ? a : b));
        return (
          <g key={box.id}>
            <path className="ring" d={ring.path} />
            <line className="lead" x1={end.x} y1={end.y} x2={near.x} y2={near.y} />
          </g>
        );
      })}
      {pairs.map(({ box, ring }) => (
        <foreignObject key={box.id} x={box.x} y={box.y} width={box.width} height={box.height}>
          <div className="tag">
            <strong>{wineTitle(ring.wine)}</strong>
            <span>{wineSubtitle(ring.wine)}</span>
          </div>
        </foreignObject>
      ))}
    </>
  );
}

function outlineBox({ rack, toScreen }: View): Box {
  const { width, height } = rackSize(rack);
  const corners = [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }].map((p) => apply(toScreen, p));
  const [xs, ys] = [corners.map((p) => p.x), corners.map((p) => p.y)];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Without markers: four handles on a still image do the same job. */
function Corners({ racks, size, onView }: { racks: Rack[]; size: Size; onView: (views: View[]) => void }) {
  const { t } = useI18n();
  const [rackId, setRackId] = useState(racks[0].id);
  const [handles, setHandles] = useState<Point[]>(() => {
    const { width: w, height: h } = size;
    return [[0.2, 0.3], [0.8, 0.3], [0.8, 0.65], [0.2, 0.65]].map(([x, y]) => ({ x: x * w, y: y * h }));
  });
  const rack = racks.find((r) => r.id === rackId) ?? racks[0];

  useEffect(() => {
    const { width, height } = rackSize(rack);
    const from = [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }];
    const toScreen = findHomography(from.map((p, i) => ({ from: p, to: handles[i] })));
    onView(toScreen ? [{ rack, toScreen, markers: 4 }] : []);
  }, [rack, handles, onView]);

  const drag = (i: number) => (event: PointerEvent<SVGCircleElement>) => {
    if (event.type === "pointerdown") event.currentTarget.setPointerCapture(event.pointerId);
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const rect = event.currentTarget.ownerSVGElement!.getBoundingClientRect();
    const at = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    setHandles((all) => all.map((p, j) => (j === i ? at : p)));
  };
  return (
    <>
      <svg className="corners" width={size.width} height={size.height}>
        <polygon points={handles.map((p) => `${p.x},${p.y}`).join(" ")} />
        {handles.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r={22} onPointerDown={drag(i)} onPointerMove={drag(i)} />
        ))}
      </svg>
      {racks.length > 1 && (
        <div className="which-rack">
          <Choices label={t.whichRack} options={racks.map((r) => ({ value: r.id, label: r.name }))} value={rackId} onChange={setRackId} />
        </div>
      )}
    </>
  );
}
