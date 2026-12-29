import type { MarkShot } from "./mark-page.ts"
import type { Point, Spot } from "./mark-places.ts"

interface Band {
  spots: Spot[]
  readonly alone: boolean
  done: number
  lap: number
  long: number
  apart: boolean
}

interface Rows {
  readonly top: number
  readonly bottom: number
  readonly from: number
  readonly to: number
  readonly lap: number
  readonly head: boolean
  readonly foot: boolean
}

type Worn = Map<HTMLElement, readonly [value: string, priority: string]>

export function shotsOf(
  win: Window,
  root: () => Element,
  spots: () => readonly Spot[],
  place: () => void,
  settle: () => void,
) {
  const PAD = 96
  const LONG = 2800
  const NUDGE = 64
  const WHOLE = { top: 0, bottom: 1, from: 0, to: 1, lap: 0, head: false, foot: false }
  const doc = win.document
  let pending: Band[] = []
  let last: Band | null = null
  let missed = 0
  const kept = new Map<Element, Point>()
  const stirred = new Map<Element, Point>()
  const calmed = new Set<Element>()
  const bare: Worn = new Map()
  const veiled: Worn = new Map()
  const fixed = new Set<Spot>()
  const bandOf = (all: Spot[], alone = false): Band => ({ spots: all, alone, done: 0, lap: 0, long: 0, apart: false })
  const rectOf = (spot: Spot) => spot.shape.getBoundingClientRect()
  const boxOf = (spot: Spot) => spot.boxes.find((box) => box.scrollHeight > box.clientHeight) ?? root()
  const hidden = (spot: Spot) => spot.node.style.visibility === "hidden"
  const lost = (spot: Spot) => {
    const r = spot.el?.getBoundingClientRect()
    return r !== undefined && r.width + r.height === 0
  }
  const hullOf = (all: readonly Spot[]) => {
    const rects = all.map(rectOf)
    return {
      left: Math.min(...rects.map((r) => r.left)),
      top: Math.min(...rects.map((r) => r.top)),
      right: Math.max(...rects.map((r) => r.right)),
      bottom: Math.max(...rects.map((r) => r.bottom)),
    }
  }
  const onScreen = (spot: Spot) => {
    const { left, right, top, bottom } = rectOf(spot)
    return (
      !hidden(spot) &&
      top >= -2 &&
      bottom <= win.innerHeight + 2 &&
      ((left >= -2 && right <= win.innerWidth + 2) || right - left > root().clientWidth)
    )
  }
  const windowOf = (box: Element) => {
    const own = box === root()
    const r = box.getBoundingClientRect()
    const left = own ? 0 : r.left + box.clientLeft
    const right = left + box.clientWidth
    const top = own ? 0 : Math.max(0, r.top + box.clientTop)
    const bottom = own ? box.clientHeight : Math.min(root().clientHeight, r.top + box.clientTop + box.clientHeight)
    const bar = (y: number) => {
      let far = 0
      for (const part of [0.1, 0.5, 0.9])
        for (let up = doc.elementFromPoint(left + (right - left) * part, y); up && up !== box; up = up.parentElement) {
          if (!/fixed|sticky/.test(win.getComputedStyle(up).position)) continue
          const b = up.getBoundingClientRect()
          if (b.height < (bottom - top) / 2)
            far = Math.max(far, y < (top + bottom) / 2 ? b.bottom - top : bottom - b.top)
          break
        }
      return far
    }
    const [head, foot] = [bar(top + 1), bar(bottom - 2)]
    const room = head + foot < (bottom - top) / 2
    return {
      left: Math.ceil(left),
      right: Math.floor(right),
      top: Math.ceil(room ? top + head : top),
      bottom: Math.floor(room ? bottom - foot : bottom),
    }
  }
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
  const wear = (worn: Worn, el: HTMLElement, name: string, value: string) => {
    if (worn.has(el)) return
    worn.set(el, [el.style.getPropertyValue(name), el.style.getPropertyPriority(name)])
    el.style.setProperty(name, value, "important")
  }
  const shed = (worn: Worn, el: HTMLElement, name: string) => {
    const was = worn.get(el)
    if (!was) return
    worn.delete(el)
    if (was[0]) el.style.setProperty(name, was[0], was[1])
    else el.style.removeProperty(name)
  }
  const calm = (box: Element) => {
    if (calmed.has(box)) return
    calmed.add(box)
    const el = (box === root() ? doc.documentElement : box) as HTMLElement
    const [wide, tall] = [box.clientWidth, box.clientHeight]
    wear(bare, el, "scrollbar-width", "none")
    if (box.clientWidth !== wide || box.clientHeight !== tall) shed(bare, el, "scrollbar-width")
  }
  const move = (box: Element, left: number, top: number) => {
    if (!left && !top) return
    const at: Point = [box.scrollLeft, box.scrollTop]
    if (!kept.has(box)) kept.set(box, at)
    if (!stirred.has(box)) stirred.set(box, at)
    calm(box)
    box.scrollBy({ left, top, behavior: "instant" })
    place()
  }
  const nudged = (box: Element, see: () => void) => {
    const [left, top] = [box.scrollLeft, box.scrollTop]
    box.scrollBy({ top: top >= NUDGE ? -NUDGE : NUDGE, behavior: "instant" })
    if (box.scrollTop === top) return
    place()
    see()
    box.scrollTo({ left, top, behavior: "instant" })
    place()
  }
  const slide = (near: number, far: number, from: number, to: number) =>
    (near >= from - 2 && far <= to + 2) || far - near > to - from ? 0 : (near + far - from - to) / 2
  const show = (box: Element, r: { left: number; top: number; right: number; bottom: number }) => {
    const view = windowOf(box)
    move(box, slide(r.left, r.right, view.left, view.right), slide(r.top, r.bottom, view.top, view.bottom))
  }
  const reveal = (spot: Spot | undefined, box: Element) => {
    if (!spot || box === root()) return
    for (const outer of [...spot.boxes.slice(spot.boxes.indexOf(box) + 1), root()])
      show(outer, box.getBoundingClientRect())
  }

  const whole = async (band: Band): Promise<Rows | null> => {
    for (const spot of band.spots)
      for (const box of spot.boxes) show(box, hullOf(band.spots.filter((one) => one.boxes.includes(box))))
    let free = band.spots
    for (let tries = 0; tries < 3 && free.length > 0; tries++) {
      const was = free.map(rectOf)
      const at = [root().scrollLeft, root().scrollTop] as const
      show(root(), hullOf(free))
      if (root().scrollLeft === at[0] && root().scrollTop === at[1]) break
      const rides = free.filter((spot, i) => {
        const r = rectOf(spot)
        return Math.abs(r.top - (was[i]?.top ?? 0)) + Math.abs(r.left - (was[i]?.left ?? 0)) >= 0.5
      })
      if (rides.length === free.length) continue
      root().scrollTo({ left: at[0], top: at[1], behavior: "instant" })
      place()
      free = rides
    }
    place()
    await painted()
    const seen = band.spots.filter(onScreen)
    for (const spot of band.spots) {
      if (seen.includes(spot)) continue
      if (band.alone) missed++
      else pending.push(bandOf([spot], true))
    }
    if (seen.length === 0) return null
    const view = windowOf(root())
    const h = hullOf(seen)
    const top = Math.max(h.top < view.top ? 0 : view.top, h.top - PAD)
    const bottom = Math.min(h.bottom > view.bottom ? root().clientHeight : view.bottom, h.bottom + PAD)
    const [head, foot] = [top === h.top - PAD, bottom === h.bottom + PAD]
    return { top, bottom, from: 0, to: root().clientWidth, lap: 0, head, foot }
  }

  const pinsOf = (box: Element) => {
    const all = [...doc.querySelectorAll<HTMLElement>("*")].filter(
      (el) => !el.hasAttribute("data-rove-marks") && /fixed|sticky/.test(win.getComputedStyle(el).position),
    )
    const was = all.map((el) => el.getBoundingClientRect().top)
    let found: HTMLElement[] = []
    nudged(box, () => {
      found = all.filter((el, i) => {
        const r = el.getBoundingClientRect()
        return r.width > 0 && r.height > 0 && Math.abs(r.top - (was[i] ?? 0)) < 0.5
      })
    })
    return found
  }

  const part = async (band: Band, box: Element): Promise<Rows | null> => {
    calm(box)
    reveal(band.spots[0], box)
    for (let twice = 0; twice < 2; twice++) {
      const view = windowOf(box)
      const h = hullOf(band.spots)
      const room = view.bottom - view.top
      band.lap = band.done === 0 || band.apart || band.long + room / 2 > LONG ? 0 : Math.floor(room / 2)
      move(box, slide(h.left, h.right, view.left, view.right), h.top - PAD + band.done - band.lap - view.top)
    }
    const starts = band.done === 0
    await painted()
    const pins = band.apart ? [] : pinsOf(box)
    for (const el of [...veiled.keys()]) if (!pins.includes(el)) shed(veiled, el, "visibility")
    const rows = () => {
      const view = windowOf(box)
      const h = hullOf(band.spots)
      const top = Math.max(view.top, h.top - PAD + band.done - band.lap)
      const bottom = Math.min(view.bottom, h.bottom + PAD)
      return { view, h, top, bottom, lap: Math.max(0, h.top - PAD + band.done - top) }
    }
    const first = rows()
    const half = (first.view.bottom - first.view.top) / 2
    for (const el of pins) {
      const r = el.getBoundingClientRect()
      const { view } = first
      const inside = r.bottom > view.top && r.top < view.bottom && r.right > view.left && r.left < view.right
      const head = r.bottom <= view.top + Math.floor(half) && band.done > 0
      const foot = r.top >= view.top + Math.ceil(half) && first.bottom < first.h.bottom + PAD - 1
      if (inside && (head || foot)) wear(veiled, el, "visibility", "hidden")
      else shed(veiled, el, "visibility")
    }
    place()
    await painted()
    const { view, h, top, bottom, lap } = rows()
    if (bottom - top - lap < 1) {
      if (band.done === 0) missed += band.spots.length
      band.done = Number.POSITIVE_INFINITY
      return null
    }
    band.long = (lap > 0 ? band.long : 0) + bottom - top - lap
    band.done = bottom >= h.bottom + PAD - 1 ? Number.POSITIVE_INFINITY : bottom - (h.top - PAD)
    const [head, foot] = [starts && top <= h.top - PAD + 0.5, bottom >= h.bottom + PAD - 0.5]
    return { top, bottom, from: view.left, to: view.right, lap, head, foot }
  }

  const probe = (all: readonly Spot[]) => {
    fixed.clear()
    for (const box of new Set(all.map(boxOf))) {
      const mine = all.filter((one) => boxOf(one) === box)
      const was = mine.map((one) => rectOf(one).top)
      nudged(box, () => {
        for (const [i, spot] of mine.entries()) if (Math.abs(rectOf(spot).top - (was[i] ?? 0)) < 0.5) fixed.add(spot)
      })
    }
  }

  const plan = () => {
    const all = spots().filter((one) => !lost(one))
    probe(all)
    const view = windowOf(root())
    const room = view.bottom - view.top
    const riders = all.filter((one) => !fixed.has(one)).sort((a, b) => rectOf(a).top - rectOf(b).top)
    const bands: Band[] = []
    for (const box of new Set(riders.map(boxOf))) {
      let band: Band | null = null
      for (const spot of riders.filter((one) => boxOf(one) === box)) {
        const r = rectOf(spot)
        const h = band && hullOf(band.spots)
        if (band && h && (Math.max(h.bottom, r.bottom) - h.top <= room || r.top - h.bottom <= PAD * 2))
          band.spots.push(spot)
        else {
          band = bandOf([spot])
          bands.push(band)
        }
      }
    }
    const [here, ...others] = bands.filter((band) => band.spots.every(onScreen))
    here?.spots.push(...others.flatMap((band) => band.spots), ...all.filter((one) => fixed.has(one)))
    if (!here && fixed.size > 0) bands.push(bandOf([...fixed]))
    const order = (band: Band) => {
      const lead = band.spots[0]
      const { top } = hullOf(band.spots)
      if (!lead || boxOf(lead) === root()) return top
      const r = boxOf(lead).getBoundingClientRect()
      return Math.min(r.bottom, Math.max(r.top, top))
    }
    return [
      ...bands.filter((band) => !others.includes(band)).sort((a, b) => order(a) - order(b)),
      ...spots()
        .filter(lost)
        .map((spot) => bandOf([spot], true)),
    ]
  }

  const next = async (): Promise<MarkShot> => {
    stirred.clear()
    for (let band = pending[0]; band; band = pending[0]) {
      const riders = band.spots.filter((one) => !fixed.has(one))
      const lead = riders[0]
      const same = lead !== undefined && riders.every((one) => boxOf(one) === boxOf(lead))
      const box = same ? boxOf(lead) : root()
      reveal(lead, box)
      const view = windowOf(box)
      const h = hullOf(riders)
      const long = band.done > 0 || (same && h.bottom - h.top > view.bottom - view.top)
      if (long && riders.length < band.spots.length) {
        pending.push(bandOf(band.spots.filter((one) => fixed.has(one))))
        band.spots = riders
      }
      const strip = long && !band.apart
      for (const spot of spots())
        spot.shot = strip && fixed.has(spot) ? "out" : long && band.spots.includes(spot) ? "reach" : undefined
      if (!long) for (const el of [...veiled.keys()]) shed(veiled, el, "visibility")
      const rows = await (long ? part(band, box) : whole(band))
      if (!long || band.done === Number.POSITIVE_INFINITY) pending = pending.filter((one) => one !== band)
      last = band
      if (!rows) continue
      const [wide, tall] = [win.innerWidth, win.innerHeight]
      return {
        seen: true,
        left: pending.length,
        missed,
        top: rows.top / tall,
        bottom: rows.bottom / tall,
        from: rows.from / wide,
        to: rows.to / wide,
        lap: rows.lap / tall,
        head: rows.head,
        foot: rows.foot,
        same: [...stirred].every(([one, [left, top]]) => one.scrollLeft === left && one.scrollTop === top),
      }
    }
    return { seen: false, left: 0, missed, ...WHOLE, same: false }
  }

  return async (which: "now" | "next" | "apart" | "back"): Promise<MarkShot | null> => {
    if (which === "back") {
      for (const [box, [left, top]] of kept) box.scrollTo({ left, top, behavior: "instant" })
      kept.clear()
      for (const el of [...bare.keys()]) shed(bare, el, "scrollbar-width")
      for (const el of [...veiled.keys()]) shed(veiled, el, "visibility")
      for (const spot of spots()) spot.shot = undefined
      calmed.clear()
      fixed.clear()
      pending = []
      last = null
      return null
    }
    if (which === "apart" && last) last.apart = true
    if (which === "now") {
      settle()
      missed = 0
      place()
      await painted()
      pending = plan()
      if (pending.length === 0) return { seen: true, left: 0, missed, ...WHOLE, same: true }
    }
    return next()
  }
}
