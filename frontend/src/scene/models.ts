/** Shapes and materials of the 3D cellar. Lengths are in metres. */
import * as THREE from "three";
import type { Colour, Wine } from "../types";

export const BOTTLE_RADIUS = 0.037;
export const BOTTLE_LENGTH = 0.3;
export const RACK_DEPTH = 0.26;
/** Clay blocks are shallower: necks stick out, as in the real thing. */
export const CLAY_DEPTH = 0.2;

/** Wine fridges are deeper: two rows of bottles, head to tail. */
export const CABINET_DEPTH = 0.42;

/** Glass seen from the front, and the capsule: how you tell wines apart in a dark cellar. */
export const GLASS: Record<Colour, string> = {
  red: "#2c4a38",
  white: "#8fa06a",
  rose: "#e39a94",
  sparkling: "#3b5a46",
  sweet: "#d9a441",
  fortified: "#4a2a1c",
};
export const CAPSULE: Record<Colour, string> = {
  red: "#8e1f45",
  white: "#d8d6a8",
  rose: "#ee9c96",
  sparkling: "#d6b75a",
  sweet: "#e08a2c",
  fortified: "#6b3a22",
};

/** One clay cell, 1 x 1 x 1, front at z = 0. Cut corners leave the diamond gaps between holes. */
export function clayGeometry() {
  const cut = 0.17;
  const shape = new THREE.Shape(
    ([[-0.5 + cut, -0.5], [0.5 - cut, -0.5], [0.5, -0.5 + cut], [0.5, 0.5 - cut], [0.5 - cut, 0.5],
      [-0.5 + cut, 0.5], [-0.5, 0.5 - cut], [-0.5, -0.5 + cut]] as [number, number][])
      .map(([x, y]) => new THREE.Vector2(x, y)),
  );
  shape.holes.push(new THREE.Path().absarc(0, 0, 0.445, 0, Math.PI * 2, true));
  return new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, curveSegments: 9 })
    .translate(0, 0, -1);
}

const profile = (points: [number, number][]) => points.map(([x, y]) => new THREE.Vector2(x, y));

/** Stands on its base at y = 0, neck up. */
export const glassGeometry = () =>
  new THREE.LatheGeometry(
    profile([
      [0, 0.008], [0.03, 0.002], [0.036, 0.006], [BOTTLE_RADIUS, 0.014], [BOTTLE_RADIUS, 0.19],
      [0.034, 0.205], [0.024, 0.222], [0.0155, 0.238], [0.0145, 0.25],
    ]),
    22,
  );

export const capsuleGeometry = () =>
  new THREE.LatheGeometry(
    profile([
      [0.0147, 0.236], [0.0152, 0.24], [0.0148, 0.288], [0.0165, 0.29], [0.0165, 0.298],
      [0.014, BOTTLE_LENGTH], [0, BOTTLE_LENGTH],
    ]),
    24,
  );

/** A big round glass jar, 1 unit tall. */
export const demijohnGeometry = () =>
  new THREE.LatheGeometry(
    profile([
      [0, 0.02], [0.2, 0], [0.27, 0.05], [0.33, 0.18], [0.35, 0.34], [0.32, 0.5], [0.23, 0.66],
      [0.12, 0.77], [0.075, 0.84], [0.07, 0.95], [0.085, 0.96], [0.085, 1], [0.06, 1], [0.055, 0.86],
    ]),
    36,
  );

/** Room for a label on the straight part of the bottle, and how far it can wrap around. */
const LABEL_HEIGHT = 0.12;
const LABEL_WIDTH = BOTTLE_RADIUS * 2.7;
const PLAIN_RATIO = 0.82;

/** `ratio` is the width of the label over its height: a real one keeps its proportions. */
export const labelGeometry = (ratio = PLAIN_RATIO) => {
  const width = Math.min(LABEL_WIDTH, LABEL_HEIGHT * ratio);
  const angle = width / BOTTLE_RADIUS;
  const geometry = new THREE.CylinderGeometry(
    BOTTLE_RADIUS + 0.0006, BOTTLE_RADIUS + 0.0006, width / ratio, 32, 1, true, -angle / 2, angle,
  );
  return geometry.translate(0, 0.1, 0);
};

/** A real label, cut out of its photo. Its shape is only known once loaded. */
export function pastedLabel(url: string, onLoad: (texture: THREE.Texture, ratio: number) => void) {
  return new THREE.TextureLoader().load(url, (texture) => {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    const { width, height } = texture.image as HTMLImageElement;
    onLoad(texture, width / height);
  });
}

const LABEL_PX = { width: 420, height: 512 };

/** A plain label with the wine's name, for wines without a photo of theirs. */
export function labelTexture(wine: Wine | undefined) {
  const canvas = document.createElement("canvas");
  Object.assign(canvas, LABEL_PX);
  const g = canvas.getContext("2d")!;
  const { width, height } = LABEL_PX;
  g.fillStyle = "#f3f2ea";
  g.fillRect(0, 0, width, height);
  g.fillStyle = wine ? CAPSULE[wine.colour] : "#55625c";
  g.fillRect(0, 0, width, 26);
  g.fillStyle = "#1e2a26";
  g.textAlign = "center";
  const font = '"Bricolage Grotesque Variable", sans-serif';
  if (wine) {
    let y = 120;
    y = write(g, wine.producer, `500 38px ${font}`, y, 44);
    y = write(g, wine.name, `700 54px ${font}`, y + 34, 58);
    if (wine.vintage) write(g, String(wine.vintage), `500 60px ${font}`, Math.max(y + 46, 440), 60);
  } else write(g, "?", `700 260px ${font}`, 350, 60);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function write(g: CanvasRenderingContext2D, text: string, font: string, y: number, step: number) {
  g.font = font;
  let line = "";
  for (const word of text.split(" ")) {
    const longer = line ? `${line} ${word}` : word;
    if (line && g.measureText(longer).width > LABEL_PX.width - 50) {
      g.fillText(line, LABEL_PX.width / 2, y);
      y += step;
      line = word;
    } else line = longer;
  }
  g.fillText(line, LABEL_PX.width / 2, y);
  return y + step / 2;
}
