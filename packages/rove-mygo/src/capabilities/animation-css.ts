import sheet from "../../.build/sheet.json"
import { later } from "../box/flush.ts"
import { geo } from "../box/geometry.ts"
import { S } from "../box/state.ts"
import { get } from "../css/cascade.ts"
import { type Comp } from "../css/computed.ts"
import { len } from "../css/length.ts"
import { hasTransition, transitionsOf } from "../css/motion.ts"
import { resized } from "../css/restyle.ts"
import { subst } from "../css/variables.ts"
import { hooks } from "../dom/hooks.ts"
import { onHostEvent } from "../host/events.ts"
import { type Spec, animations, changes, settles } from "./animation-parse.ts"
import { Anim, type Frame, framesOf, timing } from "./animation-waapi.ts"

const MOVES = "translate scale rotate transform width height left top right bottom inset-inline-start".split(" ")

type Tracks = Record<string, [number, number][]>

interface Run {
  spec: Spec
  tracks: Tracks
  start: number
  state: "running" | "finished" | "idle"
  timers: any[]
  done: (() => void)[]
  failed: ((why: unknown) => void)[]
}

const keyframes = ((sheet as any).keyframes ?? {}) as Record<string, [number, Record<string, string>][]>
const running = new Map<any, Run[]>()
const sent = new Map<any, string>()
const asked = new Set<any>()
const parked = new Set<any>()
const scripted = new Map<any, { anim: Anim; frames: Frame[]; spec: ReturnType<typeof timing> }[]>()
const G = globalThis as any

function values(decl: Record<string, string>, C: Comp): Record<string, number> {
  const out: Record<string, number> = {}
  const value = (p: string) => (decl[p] === undefined ? undefined : subst(decl[p]!, C))
  const move = (axis: "x" | "y", v: string | undefined) => {
    const l = len(v ?? "0", C.inh.fs)
    if (!l) return
    out[axis] = l.p
    out[`${axis}p`] = l.c
  }
  const num = (v: string) => Number.parseFloat(v) * (v.trim().endsWith("%") ? 0.01 : 1)
  const opacity = value("opacity")
  if (opacity !== undefined) out.o = num(opacity)
  const translate = value("translate")
  if (translate !== undefined) {
    const [x, y] = translate === "none" ? ["0", "0"] : translate.split(/\s+(?![^(]*\))/)
    move("x", x)
    move("y", y)
  }
  const scale = value("scale")
  if (scale !== undefined) {
    const [x, y] = scale === "none" ? ["1"] : scale.trim().split(/\s+/)
    if (y === undefined) out.sc = num(x!)
    else {
      out.sx = num(x!)
      out.sy = num(y)
    }
  }
  const rotate = value("rotate")
  if (rotate !== undefined) out.rot = rotate === "none" ? 0 : Number.parseFloat(rotate)
  const transform = value("transform")
  if (transform !== undefined) {
    Object.assign(out, { x: 0, xp: 0, y: 0, yp: 0, sc: 1 })
    for (const [, fn, arg] of transform.matchAll(/(\w+)\(([^()]*(?:\([^()]*\))*[^()]*)\)/g)) {
      const [a, b] = arg!.split(",").map((s) => s.trim())
      if (fn === "translateX") move("x", a)
      else if (fn === "translateY") move("y", a)
      else if (fn === "translate") {
        move("x", a)
        move("y", b)
      } else if (fn === "scale") out.sc = num(a!)
      else if (fn === "scaleX") out.sx = num(a!)
      else if (fn === "scaleY") out.sy = num(a!)
      else if (fn === "rotate") out.rot = Number.parseFloat(a!)
    }
  }
  return out
}

function tracks(frames: [number, Record<string, string>][], C: Comp): Tracks {
  const out: Tracks = {}
  for (const [offset, decl] of frames) {
    for (const [p, v] of Object.entries(values(decl, C))) (out[p] ??= []).push([offset, v])
  }
  return out
}

function emit(el: any, run: Run, type: string, elapsed: number) {
  if (!el.isConnected) return
  const e = new G.AnimationEvent(type, { bubbles: true })
  Object.assign(e, { animationName: run.spec.name, elapsedTime: elapsed / 1000, pseudoElement: "" })
  el.dispatchEvent(e)
}

function finish(el: any, run: Run) {
  if (run.state !== "running") return
  run.state = "finished"
  for (const t of run.timers) clearTimeout(t)
  emit(el, run, "animationend", Math.max(run.spec.duration * run.spec.count, 0))
  for (const ok of run.done.splice(0)) ok()
  run.failed.length = 0
}

function cancel(el: any, run: Run) {
  const was = run.state
  run.state = "idle"
  for (const t of run.timers) clearTimeout(t)
  if (was === "running") emit(el, run, "animationcancel", Math.max(performance.now() - run.start - run.spec.delay, 0))
  const gone = Object.assign(new Error("The user aborted a request."), { name: "AbortError" })
  for (const no of run.failed.splice(0)) no(gone)
  run.done.length = 0
}

function begin(el: any, spec: Spec, C: Comp): Run {
  const run: Run = {
    spec,
    tracks: tracks(keyframes[spec.name]!, C),
    start: performance.now(),
    state: "running",
    timers: [],
    done: [],
    failed: [],
  }
  run.timers.push(setTimeout(() => emit(el, run, "animationstart", 0), Math.max(spec.delay, 0)))
  if (spec.count >= 0)
    run.timers.push(setTimeout(() => finish(el, run), Math.max(spec.delay + spec.duration * spec.count, 0)))
  return run
}

const hidden = (el: any) => {
  if (!el.isConnected) return true
  for (let p = el; p; p = p.parentElement) if (p.C?.display === "none") return true
  return false
}

function wanted(el: any): Spec[] {
  if (!el.C) return []
  const C: Comp = el.C
  const v = (p: string) => {
    const x = get(C, p)
    return x === undefined ? undefined : subst(x, C)
  }
  const short = v("animation")
  if (!short) return []
  return animations(short, {
    duration: v("animation-duration"),
    delay: v("animation-delay"),
    fill: v("animation-fill-mode"),
    easing: v("animation-timing-function"),
    direction: v("animation-direction"),
    count: v("animation-iteration-count"),
  }).filter((s) => keyframes[s.name])
}

function update(el: any) {
  const was = running.get(el) ?? []
  const specs = wanted(el)
  const gone = hidden(el)
  if (gone && specs.length && el.isConnected) parked.add(el)
  else parked.delete(el)
  const next = gone ? [] : specs.map((s) => was.find((r) => r.spec.name === s.name) ?? begin(el, s, el.C))
  for (const run of was) if (!next.includes(run)) cancel(el, run)
  if (next.length) running.set(el, next)
  else running.delete(el)
}

function send(el: any) {
  const id = el.bx?.id
  const css = running.get(el) ?? []
  const js = (scripted.get(el) ?? []).filter((r) => r.anim.playState !== "idle")
  const key =
    id === undefined
      ? ""
      : `${id}:${css.map((r) => `${r.spec.name}@${r.start}`)}:${js.map((r) => `${r.anim.start}${r.anim.playState}`)}`
  if (key === (sent.get(el) ?? "")) return
  if (id !== undefined && el.C) {
    const now = performance.now()
    S.ops.push([
      "an",
      id,
      [
        ...css.map((r) => ({ ...r.spec, id: `${r.spec.name}@${r.start}`, at: now - r.start, f: r.tracks })),
        ...js.map((r, i) => ({
          ...r.spec,
          easing: "linear",
          id: `js${r.anim.start}.${i}`,
          at: r.anim.playState === "finished" ? r.spec.delay + r.spec.duration * r.spec.count : now - r.anim.start,
          f: tracks(
            r.frames.map((f) => [f.offset, f.values]),
            el.C,
          ),
        })),
      ],
    ])
  }
  if (css.length || js.length) sent.set(el, key)
  else sent.delete(el)
}

function animate(el: any, keyframes: any, options: any): Anim {
  const spec = timing(options)
  const anim: Anim = new Anim(spec.count < 0 ? Infinity : spec.delay + spec.duration * spec.count, () => {
    const list = scripted.get(el)
    if (!list) return
    const left = list.filter(
      (r) => r.anim.playState === "running" || (r.anim.playState === "finished" && /forwards|both/.test(r.spec.fill)),
    )
    if (left.length) scripted.set(el, left)
    else scripted.delete(el)
    asked.add(el)
    later()
  })
  const list = scripted.get(el) ?? []
  list.push({ anim, frames: framesOf(keyframes), spec })
  scripted.set(el, list)
  asked.add(el)
  later()
  return anim
}

function handle(el: any, run: Run) {
  let finished: Promise<unknown> | undefined
  const live = {
    animationName: run.spec.name,
    get playState() {
      return run.state
    },
    get finished() {
      return (finished ??=
        run.state === "finished"
          ? Promise.resolve()
          : new Promise<void>((ok, no) => {
              run.done.push(ok)
              run.failed.push(no)
            }))
    },
    finish() {
      finish(el, run)
    },
    cancel() {
      cancel(el, run)
      asked.add(el)
      later()
    },
  }
  return Object.defineProperties(new G.CSSAnimation(), Object.getOwnPropertyDescriptors(live))
}

export function install() {
  hooks.animate = animate
  onHostEvent("motion", (x) => {
    G.__reduceMotion = x.reduce
    resized()
  })
  const waits = new WeakMap<object, number>()
  let forget: any,
    movingUntil = 0
  const waitOf = (C: Comp) => {
    let wait = waits.get(C)
    if (wait === undefined) waits.set(C, (wait = hasTransition(C) ? settles(transitionsOf(C)) : 0))
    return wait
  }
  const moved = changes()
  const shape = (C: Comp) =>
    MOVES.map((p) => {
      const x = get(C, p)
      return x === undefined ? "" : subst(x, C)
    }).join("|")
  const remeasure = (el: any) => {
    const wait = waitOf(el.C)
    if (!wait || !moved(el, shape(el.C))) return
    movingUntil = Math.max(movingUntil, performance.now() + wait + 200)
    forget ??= setInterval(() => {
      geo.clear()
      if (performance.now() < movingUntil) return
      clearInterval(forget)
      forget = undefined
    }, 100)
  }
  S.anim = (el: any) => {
    if (el.pseudo) return
    if (el.C && !G.__reduceMotion) remeasure(el)
    if (running.has(el) || sent.has(el) || scripted.has(el) || (el.C && get(el.C, "animation") !== undefined))
      asked.add(el)
  }
  S.beforeSend = () => {
    for (const el of running.keys()) if (hidden(el)) asked.add(el)
    for (const el of parked) if (!el.isConnected || !hidden(el)) asked.add(el)
    for (const el of asked) {
      if (el.C) update(el)
      else parked.delete(el)
      send(el)
    }
    asked.clear()
  }
  hooks.getAnimations = (el: any, options?: { subtree?: boolean }) => {
    G.__flushStyle()
    for (const each of asked) update(each)
    const out: any[] = []
    for (const [target, list] of running) {
      if (target !== el && !(options?.subtree && el.contains(target))) continue
      for (const run of list)
        if (run.state === "running" || (run.state === "finished" && /forwards|both/.test(run.spec.fill)))
          out.push(handle(target, run))
    }
    for (const [target, list] of scripted)
      if (target === el || (options?.subtree && el.contains(target))) out.push(...list.map((r) => r.anim))
    return out
  }
}
