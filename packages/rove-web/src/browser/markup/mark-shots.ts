import type { MarkShot } from "./mark-page.ts"
import type { Point, Spot } from "./mark-places.ts"

interface Piece {
  readonly spot: Spot
  readonly from: number
  readonly to: number
}

export function shotsOf(
  win: Window,
  root: () => Element,
  spots: () => readonly Spot[],
  place: () => void,
  settle: () => void,
) {
  let pending: Piece[] = []
  let missed = 0
  const kept = new Map<Element, Point>()
  const boundsOf = ({ spot, from, to }: Piece) => {
    const r = spot.shape.getBoundingClientRect()
    return { left: r.left, right: r.right, top: r.top + r.height * from, bottom: r.top + r.height * to }
  }
  const shown = (piece: Piece) => {
    const { left, right, top, bottom } = boundsOf(piece)
    const { innerWidth, innerHeight } = win
    return (
      piece.spot.node.style.visibility !== "hidden" &&
      top >= -2 &&
      bottom <= innerHeight + 2 &&
      ((left >= -2 && right <= innerWidth + 2) || right - left > root().clientWidth)
    )
  }
  const covered = (piece: Piece) => {
    const { left, right, top, bottom } = boundsOf(piece)
    const { el } = piece.spot
    const over = win.document.elementFromPoint((left + right) / 2, (top + bottom) / 2)
    return !!over && !!el && !el.contains(over) && !over.contains(el)
  }
  const clear = (piece: Piece) => shown(piece) && !covered(piece)
  const painted = () =>
    new Promise<void>((done) => {
      const late = win.setTimeout(done, 200)
      win.requestAnimationFrame(() =>
        win.requestAnimationFrame(() => {
          win.clearTimeout(late)
          done()
        }),
      )
    })
  const reveal = (piece: Piece) => {
    const hid = covered(piece)
    for (const box of [...piece.spot.boxes, root()]) {
      const r = boundsOf(piece)
      const b =
        box === root()
          ? { left: 0, top: 0, right: box.clientWidth, bottom: box.clientHeight }
          : box.getBoundingClientRect()
      const off = (near: number, far: number, from: number, to: number) =>
        !hid && near >= from && far <= to ? 0 : (near + far - from - to) / 2
      const by = { left: off(r.left, r.right, b.left, b.right), top: off(r.top, r.bottom, b.top, b.bottom) }
      if (!by.left && !by.top) continue
      if (!kept.has(box)) kept.set(box, [box.scrollLeft, box.scrollTop])
      box.scrollBy({ ...by, behavior: "instant" })
      place()
    }
  }
  return async (which: "now" | "next" | "back"): Promise<MarkShot | null> => {
    if (which === "back") {
      for (const [box, [left, top]] of kept) box.scrollTo({ left, top, behavior: "instant" })
      kept.clear()
      pending = []
      return null
    }
    let seen = which === "now"
    if (seen) {
      settle()
      missed = 0
      place()
      await painted()
      pending = spots().flatMap((spot) => {
        const n = Math.max(1, Math.ceil(spot.shape.getBoundingClientRect().height / (root().clientHeight * 0.8)))
        return Array.from({ length: n }, (_, i) => ({ spot, from: i / n, to: (i + 1) / n }))
      })
      pending = pending.filter((piece) => !clear(piece))
    }
    while (!seen && pending.length > 0) {
      const [piece] = pending as [Piece, ...Piece[]]
      reveal(piece)
      await painted()
      seen = shown(piece)
      if (!seen) missed++
      pending = pending.filter((one) => one !== piece && !clear(one))
    }
    return { seen, left: pending.length, missed }
  }
}
