/**
 * Plane-to-plane perspective mapping.
 *
 * The front of a rack is flat, so one 3x3 matrix takes any point on it (in
 * millimetres) to its pixel in the camera image. Four known points are enough;
 * more points average out the detection noise.
 */
export interface Point {
  x: number;
  y: number;
}
export type Matrix3 = readonly number[]; // 9 values, row by row

export interface Pair {
  from: Point;
  to: Point;
}

/** Centre the points and bring them near 1, or the equations lose precision. */
function normaliser(points: Point[]): Matrix3 {
  const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
  const cy = points.reduce((s, p) => s + p.y, 0) / points.length;
  const spread = points.reduce((s, p) => s + Math.hypot(p.x - cx, p.y - cy), 0) / points.length;
  const k = Math.SQRT2 / (spread || 1);
  return [k, 0, -k * cx, 0, k, -k * cy, 0, 0, 1];
}

export function multiply(a: Matrix3, b: Matrix3): Matrix3 {
  return Array.from({ length: 9 }, (_, i) => {
    const row = Math.floor(i / 3) * 3;
    const col = i % 3;
    return a[row] * b[col] + a[row + 1] * b[col + 3] + a[row + 2] * b[col + 6];
  });
}

export function invert(m: Matrix3): Matrix3 | null {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = f * g - d * i;
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-14) return null;
  return [
    A, c * h - b * i, b * f - c * e,
    B, a * i - c * g, c * d - a * f,
    C, b * g - a * h, a * e - b * d,
  ].map((v) => v / det);
}

export function apply(m: Matrix3, p: Point): Point {
  const w = m[6] * p.x + m[7] * p.y + m[8];
  return {
    x: (m[0] * p.x + m[1] * p.y + m[2]) / w,
    y: (m[3] * p.x + m[4] * p.y + m[5]) / w,
  };
}

/** Gaussian elimination with partial pivoting. Null when there is no single solution. */
function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    if (Math.abs(m[pivot][col]) < 1e-10) return null;
    [m[col], m[pivot]] = [m[pivot], m[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = m[r][col] / m[col][col];
      for (let c = col; c <= n; c++) m[r][c] -= factor * m[col][c];
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}

/** Least-squares homography from at least four pairs, no three of them aligned. */
export function findHomography(pairs: Pair[]): Matrix3 | null {
  if (pairs.length < 4) return null;
  const nFrom = normaliser(pairs.map((p) => p.from));
  const nTo = normaliser(pairs.map((p) => p.to));
  // Normal equations: accumulate AtA and Atb directly.
  const ata = Array.from({ length: 8 }, () => new Array<number>(8).fill(0));
  const atb = new Array<number>(8).fill(0);
  for (const pair of pairs) {
    const { x, y } = apply(nFrom, pair.from);
    const { x: u, y: v } = apply(nTo, pair.to);
    const equations: [number[], number][] = [
      [[x, y, 1, 0, 0, 0, -u * x, -u * y], u],
      [[0, 0, 0, x, y, 1, -v * x, -v * y], v],
    ];
    for (const [row, value] of equations) {
      for (let i = 0; i < 8; i++) {
        atb[i] += row[i] * value;
        for (let j = 0; j < 8; j++) ata[i][j] += row[i] * row[j];
      }
    }
  }
  const h = solve(ata, atb);
  const back = invert(nTo);
  if (!h || !back) return null;
  return multiply(multiply(back, [...h, 1]), nFrom);
}
