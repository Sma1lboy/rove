import sheet from "../../.build/sheet.json"
import { later } from "../box/flush.ts"
import { S } from "../box/state.ts"
import { get } from "../css/cascade.ts"
import { type Comp } from "../css/computed.ts"
import { len } from "../css/length.ts"
import { resized } from "../css/restyle.ts"
import { subst } from "../css/variables.ts"
import { hooks } from "../dom/hooks.ts"
import { onHostEvent } from "../host/events.ts"
import { type Spec, animations } from "./animation-parse.ts"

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
const G = globalThis as any

G.CSSAnimation ??= class CSSAnimation {}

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

function tracks(name: string, C: Comp): Tracks {
  const out: Tracks = {}
  for (const [offset, decl] of keyframes[name]!) {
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
    tracks: tracks(spec.name, C),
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
  const next = hidden(el) ? [] : wanted(el).map((s) => was.find((r) => r.spec.name === s.name) ?? begin(el, s, el.C))
  for (const run of was) if (!next.includes(run)) cancel(el, run)
  if (next.length) running.set(el, next)
  else running.delete(el)
}

function send(el: any) {
  const id = el.bx?.id
  const list = running.get(el) ?? []
  const key = id === undefined ? "" : `${id}:${list.map((r) => `${r.spec.name}@${r.start}`)}`
  if (key === (sent.get(el) ?? "")) return
  if (id !== undefined) {
    S.ops.push([
      "an",
      id,
      list.map((r) => ({ ...r.spec, id: `${r.spec.name}@${r.start}`, at: performance.now() - r.start, f: r.tracks })),
    ])
  }
  if (list.length) sent.set(el, key)
  else sent.delete(el)
}

function handle(el: any, run: Run) {
  let finished: Promise<unknown> | undefined
  return Object.assign(new G.CSSAnimation(), {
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
  })
}

export function install() {
  onHostEvent("motion", (x) => {
    G.__reduceMotion = x.reduce
    resized()
  })
  S.anim = (el: any) => {
    if (el.pseudo) return
    if (running.has(el) || sent.has(el) || (el.C && get(el.C, "animation") !== undefined)) asked.add(el)
  }
  S.beforeSend = () => {
    for (const el of running.keys()) if (hidden(el)) asked.add(el)
    for (const el of asked) {
      update(el)
      send(el)
    }
    asked.clear()
  }
  ;(hooks as any).getAnimations = (el: any, options?: { subtree?: boolean }) => {
    G.__flushStyle()
    for (const each of asked) update(each)
    const out: any[] = []
    for (const [target, list] of running) {
      if (target !== el && !(options?.subtree && el.contains(target))) continue
      for (const run of list)
        if (run.state === "running" || (run.state === "finished" && /forwards|both/.test(run.spec.fill)))
          out.push(handle(target, run))
    }
    return out
  }
}
