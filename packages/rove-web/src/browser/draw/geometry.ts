export type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number]

export interface Edges {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

export interface Own {
  readonly matrix: Matrix
  readonly flat: boolean
  readonly turned: boolean
}

export const SAME: Matrix = [1, 0, 0, 1, 0, 0]
export const px = (value: string): number => Number.parseFloat(value) || 0
export const round = (n: number): number => Math.round(n * 1000) / 1000
export const moved = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y]
export const straight = (m: Matrix): boolean => Math.abs(m[1]) + Math.abs(m[2]) < 1e-6
export const areaOf = (r: Edges): number => Math.max(0, r.right - r.left) * Math.max(0, r.bottom - r.top)

export const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
]

export const at = (m: Matrix, x: number, y: number): readonly [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
]

export const placed = (x: number, y: number, w?: number, h?: number): string =>
  `margin:${round(y)}px 0 0 ${round(x)}px${w === undefined ? "" : `;width:${round(w)}px`}${h === undefined ? "" : `;height:${round(h)}px`}`

export function inverse(m: Matrix): Matrix | null {
  const det = m[0] * m[3] - m[1] * m[2]
  if (Math.abs(det) < 1e-9) return null
  const [a, b, c, d] = [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det]
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])]
}

export function hull(m: Matrix, r: Edges): Edges {
  const all = [at(m, r.left, r.top), at(m, r.right, r.top), at(m, r.left, r.bottom), at(m, r.right, r.bottom)]
  const [xs, ys] = [all.map((p) => p[0]), all.map((p) => p[1])]
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) }
}

export const meet = (a: Edges, b: Edges): Edges => ({
  left: Math.max(a.left, b.left),
  top: Math.max(a.top, b.top),
  right: Math.min(a.right, b.right),
  bottom: Math.min(a.bottom, b.bottom),
})

export const touches = (a: Edges, b: Edges, slack = 0): boolean =>
  a.left < b.right + slack && a.right > b.left - slack && a.top < b.bottom + slack && a.bottom > b.top - slack

export function sizeIn(m: Matrix, r: Edges, tall?: number): readonly [width: number, height: number] {
  const [w, h] = [r.right - r.left, r.bottom - r.top]
  const [a, b, c, d] = [Math.abs(m[0]), Math.abs(m[1]), Math.abs(m[2]), Math.abs(m[3])]
  const det = a * d - b * c
  if (tall === undefined || Math.abs(det) > 0.2 * (a * a + b * b)) return [(d * w - c * h) / det, (a * h - b * w) / det]
  return [a > b ? (w - c * tall) / a : (h - d * tall) / b, tall]
}

const angle = (value: string): number =>
  px(value) * (value.endsWith("turn") ? 360 : /\drad$/.test(value) ? 180 / Math.PI : 1)

export function ownMatrix(
  Reader: typeof DOMMatrix,
  cs: CSSStyleDeclaration,
  width: () => readonly [number, number],
): Own | null {
  const { transform, translate, rotate, scale } = cs
  const zoom = Number(cs.getPropertyValue("zoom") || 1) || 1
  const set = (value: string | undefined) => value !== undefined && value !== "" && value !== "none"
  if (![transform, translate, rotate, scale].some(set) && zoom === 1) return null
  let all = new Reader()
  const [w, h] = width()
  if (zoom !== 1) all = all.scale(zoom, zoom)
  const [ox = 0, oy = 0] = cs.transformOrigin.split(" ").map(px)
  all = all.translate(ox, oy)
  if (set(translate)) {
    const [x = "0", y = "0"] = translate.split(" ")
    all = all.translate(x.endsWith("%") ? (px(x) / 100) * w : px(x), y.endsWith("%") ? (px(y) / 100) * h : px(y))
  }
  if (set(rotate)) {
    const parts = rotate.split(" ")
    const by = angle(parts.at(-1) ?? "0")
    const named = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[parts[0] ?? ""]
    const [x = 0, y = 0, z = 1] = named ?? (parts.length === 4 ? parts.map(Number) : [0, 0, 1])
    all = all.rotateAxisAngle(x, y, z, by)
  }
  if (set(scale)) {
    const [x = 1, y = x] = scale.split(" ").map(Number)
    all = all.scale(x, y)
  }
  if (set(transform)) all = all.multiply(new Reader(transform))
  all = all.translate(-ox, -oy)
  const small = (...ns: number[]) => ns.every((n) => Math.abs(n) < 1e-4)
  return {
    matrix: [all.a, all.b, all.c, all.d, all.e, all.f],
    flat: small(all.m14, all.m24, all.m34) && (small(all.m13, all.m23) || Math.abs(all.m33) > 0.9999),
    turned: all.m33 < 0,
  }
}

export const matrixCss = (m: Matrix): string => `transform-origin:0 0;transform:matrix(${m.map(round).join()});`
