import { describe, expect, test } from "bun:test"
import type { TerminalBufferState } from "@gespenst/core/headless"
import { type ScrollTarget, SmoothScrollController, edgeRowSpec } from "../src/ghostty/smooth-scroll.ts"
import type { GhosttyTerminal } from "../src/ghostty/terminal.ts"
import { attachGhosttyScroll } from "../src/terminal/ghostty/term-ghostty-scroll.ts"

function fakeTarget(opts: {
  scrollbackRows?: number
  viewportY?: number
  viewportLength?: number
  screen?: "normal" | "alternate"
}): ScrollTarget & { state: TerminalBufferState } {
  const scrollbackRows = opts.scrollbackRows ?? 100
  const viewportLength = opts.viewportLength ?? 24
  let viewportY = opts.viewportY ?? scrollbackRows
  let screen = opts.screen ?? "normal"
  const state = (): TerminalBufferState => ({
    screen,
    totalRows: scrollbackRows + viewportLength,
    scrollbackRows,
    viewportY,
    viewportLength,
    cursorX: 0,
    cursorY: 0,
    revision: 1,
  })
  return {
    get state() {
      return state()
    },
    set state(next: TerminalBufferState) {
      viewportY = next.viewportY
      screen = next.screen
    },
    bufferState: state,
    scrollLines(delta: number) {
      viewportY = Math.max(0, Math.min(scrollbackRows, viewportY + Math.trunc(delta)))
    },
  }
}

function makeClock() {
  let now = 1000
  let nextId = 1
  const timers = new Map<number, { at: number; cb: () => void }>()
  return {
    now: () => now,
    setTimer(cb: () => void, ms: number): ReturnType<typeof setTimeout> {
      const id = nextId++
      timers.set(id, { at: now + ms, cb })
      return id as unknown as ReturnType<typeof setTimeout>
    },
    clearTimer(id: ReturnType<typeof setTimeout>) {
      timers.delete(id as unknown as number)
    },
    advance(ms: number) {
      now += ms
      for (const [id, t] of [...timers.entries()]) {
        if (t.at <= now) {
          timers.delete(id)
          t.cb()
        }
      }
    },
  }
}

describe("SmoothScrollController", () => {
  test("scrolling across row boundaries moves the visual position monotonically with zero backwards jump", () => {
    const clock = makeClock()
    const target = fakeTarget({ scrollbackRows: 100, viewportY: 50 })
    const ctrl = new SmoothScrollController({
      onNeedRender: () => {},
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    })

    const ch = 42
    const visualPos = () => target.state.viewportY * ch - ctrl.pixelOffset(ch)

    let prev = visualPos()
    for (let i = 0; i < 40; i++) {
      ctrl.by(7 / 21, target)
      const next = visualPos()
      expect(next).toBeGreaterThan(prev)
      expect(next - prev).toBeGreaterThanOrEqual(13)
      expect(next - prev).toBeLessThanOrEqual(15)
      prev = next
    }
    expect(target.state.viewportY).toBeGreaterThan(60)

    for (let i = 0; i < 40; i++) {
      ctrl.by(-7 / 21, target)
      const next = visualPos()
      expect(next).toBeLessThan(prev)
      expect(prev - next).toBeGreaterThanOrEqual(13)
      expect(prev - next).toBeLessThanOrEqual(15)
      prev = next
    }
  })

  test("clamps sub-line offset at top, bottom, empty scrollback, and resets on alternate screen", () => {
    const clock = makeClock()
    const target = fakeTarget({ scrollbackRows: 50, viewportY: 50 })
    const ctrl = new SmoothScrollController({
      onNeedRender: () => {},
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    })

    ctrl.by(0.3, target)
    expect(ctrl.carry).toBe(0)
    expect(ctrl.pixelOffset(40)).toBe(0)

    ctrl.by(-0.3, target)
    expect(ctrl.carry).toBeCloseTo(-0.3)
    expect(ctrl.pixelOffset(40)).toBe(12)

    target.state = { ...target.state, viewportY: 0 }
    ctrl.by(-0.4, target)
    expect(ctrl.carry).toBe(0)

    ctrl.by(0.3, target)
    expect(ctrl.carry).toBeCloseTo(0.3)

    target.state = { ...target.state, screen: "alternate" }
    expect(ctrl.clamp(target.state)).toBe(true)
    expect(ctrl.carry).toBe(0)

    const empty = fakeTarget({ scrollbackRows: 0, viewportY: 0 })
    ctrl.by(-0.4, empty)
    expect(ctrl.carry).toBe(0)
    ctrl.by(0.4, empty)
    expect(ctrl.carry).toBe(0)
  })

  test("settles smoothly to zero after idle, ignores duplicate settle calls, and hands off cleanly if interrupted", () => {
    const clock = makeClock()
    const target = fakeTarget({ scrollbackRows: 50, viewportY: 25 })
    let renders = 0
    const ctrl = new SmoothScrollController({
      onNeedRender: () => {
        renders++
      },
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    })

    ctrl.by(0.4, target)
    expect(ctrl.carry).toBeCloseTo(0.4)
    expect(ctrl.animating).toBe(false)

    clock.advance(140)
    expect(ctrl.animating).toBe(true)
    expect(renders).toBe(1)

    clock.advance(45)
    ctrl.settle()
    expect(renders).toBe(1)
    ctrl.tick(target)
    const mid = ctrl.carry
    expect(mid).toBeGreaterThan(0)
    expect(mid).toBeLessThan(0.4)

    ctrl.by(0.1, target)
    expect(ctrl.animating).toBe(false)
    expect(ctrl.carry).toBeCloseTo(mid + 0.1)

    ctrl.settle()
    clock.advance(100)
    ctrl.tick(target)
    expect(ctrl.carry).toBe(0)
    expect(ctrl.animating).toBe(false)
  })

  test("mouse-wheel glide traverses requested rows monotonically, stacks notches, reverses, and resets cleanly", () => {
    const clock = makeClock()
    const target = fakeTarget({ scrollbackRows: 100, viewportY: 50 })
    const ctrl = new SmoothScrollController({
      onNeedRender: () => {},
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    })

    ctrl.glide(-3)
    ctrl.glide(-2)
    expect(ctrl.animating).toBe(true)
    let prev = target.state.viewportY * 40 - ctrl.pixelOffset(40)
    for (let i = 0; i < 60 && ctrl.animating; i++) {
      clock.advance(16)
      ctrl.tick(target)
      const next = target.state.viewportY * 40 - ctrl.pixelOffset(40)
      expect(next).toBeLessThanOrEqual(prev)
      prev = next
    }
    expect(ctrl.animating).toBe(false)
    expect(target.state.viewportY).toBe(45)
    expect(ctrl.carry).toBeCloseTo(0)

    ctrl.glide(-4)
    clock.advance(16)
    ctrl.tick(target)
    ctrl.glide(2)
    for (let i = 0; i < 60 && ctrl.animating; i++) {
      clock.advance(16)
      ctrl.tick(target)
    }
    expect(target.state.viewportY).toBeGreaterThanOrEqual(45)

    ctrl.glide(-5)
    clock.advance(16)
    ctrl.tick(target)
    expect(ctrl.reset()).toBe(true)
    expect(ctrl.animating).toBe(false)
    expect(ctrl.carry).toBe(0)
  })

  test("edgeRowSpec picks the adjacent buffer row revealed by offsetY", () => {
    const mid = fakeTarget({ scrollbackRows: 50, viewportY: 20, viewportLength: 24 }).state
    expect(edgeRowSpec(mid, 0)).toBeNull()
    expect(edgeRowSpec(mid, 10)).toEqual({ bufferIndex: 19, rowY: -1, side: "top" })
    expect(edgeRowSpec(mid, -10)).toEqual({ bufferIndex: 44, rowY: 24, side: "bottom" })

    const top = fakeTarget({ scrollbackRows: 50, viewportY: 0, viewportLength: 24 }).state
    expect(edgeRowSpec(top, 10)).toBeNull()
    expect(edgeRowSpec(top, -10)).toEqual({ bufferIndex: 24, rowY: 24, side: "bottom" })

    const bottom = fakeTarget({ scrollbackRows: 50, viewportY: 50, viewportLength: 24 }).state
    expect(edgeRowSpec(bottom, -10)).toBeNull()
    expect(edgeRowSpec(bottom, 10)).toEqual({ bufferIndex: 49, rowY: -1, side: "top" })

    const alt = fakeTarget({ scrollbackRows: 50, viewportY: 20, screen: "alternate" }).state
    expect(edgeRowSpec(alt, 10)).toBeNull()
  })
})

describe("attachGhosttyScroll DOM boundary", () => {
  function setupScrollHost(initialState: Partial<TerminalBufferState> = {}) {
    const listeners = new Map<string, Array<(e: unknown) => void>>()
    const canvas = { style: { transform: "", transition: "" } }
    const calls: Array<{ type: string; value?: number | string }> = []
    let state: TerminalBufferState = {
      screen: "normal",
      totalRows: 124,
      scrollbackRows: 100,
      viewportY: 100,
      viewportLength: 24,
      cursorX: 0,
      cursorY: 0,
      revision: 1,
      modes: {
        applicationCursorKeysMode: false,
        applicationKeypadMode: false,
        bracketedPasteMode: false,
        insertMode: false,
        mouseTrackingMode: "none",
        originMode: false,
        reverseWraparoundMode: false,
        sendFocusMode: false,
        synchronizedOutputMode: false,
        wraparoundMode: true,
      },
      ...initialState,
    }
    const el = {
      addEventListener(type: string, fn: (e: unknown) => void) {
        const list = listeners.get(type) ?? []
        list.push(fn)
        listeners.set(type, list)
      },
      removeEventListener(type: string, fn: (e: unknown) => void) {
        const list = listeners.get(type)
        if (!list) return
        const idx = list.indexOf(fn)
        if (idx >= 0) list.splice(idx, 1)
      },
    }
    const gterm = {
      geometry: { cols: 80, rows: 24, cellWidthPx: 18, cellHeightPx: 40, widthPx: 1440, heightPx: 960 },
      element: {
        clientHeight: 480,
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 720, height: 480 }),
        querySelectorAll: () => [canvas],
      },
      scrollSmooth: (delta: number) => calls.push({ type: "smooth", value: delta }),
      scrollGlide: (delta: number) => calls.push({ type: "glide", value: delta }),
      settleSmoothScroll: () => calls.push({ type: "settle" }),
      resetSmoothScroll: () => calls.push({ type: "reset" }),
      scrollLines: (lines: number) => calls.push({ type: "scrollLines", value: lines }),
    }
    const inputs: string[] = []
    const handle = attachGhosttyScroll(
      el as unknown as HTMLElement,
      gterm as unknown as GhosttyTerminal,
      () => state,
      (data) => inputs.push(data),
    )
    const fire = (type: string, event: Record<string, unknown>) => {
      let prevented = false
      let stopped = false
      const ev = {
        preventDefault: () => {
          prevented = true
        },
        stopImmediatePropagation: () => {
          stopped = true
        },
        ...event,
      }
      for (const fn of listeners.get(type) ?? []) fn(ev)
      return { prevented, stopped }
    }
    return {
      handle,
      calls,
      inputs,
      canvas,
      fire,
      listeners,
      setState(patch: Partial<TerminalBufferState>) {
        state = { ...state, ...patch }
      },
    }
  }

  test("trackpad wheel forwards fractional rows to the worker and never mutates canvas CSS transform", () => {
    const h = setupScrollHost()
    const r = h.fire("wheel", { deltaX: 0, deltaY: -10, deltaMode: 0, timeStamp: 100, ctrlKey: false, shiftKey: false })
    expect(r.prevented).toBe(true)
    expect(r.stopped).toBe(true)
    expect(h.calls).toEqual([{ type: "smooth", value: -0.5 }])
    expect(h.canvas.style.transform).toBe("")
    expect(h.canvas.style.transition).toBe("")

    let t = 116
    for (const px of [-24, -18, -12, -8, -5, -2, -2, -1]) {
      h.fire("wheel", { deltaX: 0, deltaY: px, deltaMode: 0, timeStamp: t, ctrlKey: false, shiftKey: false })
      t += 16
    }
    expect(h.calls.some((c) => c.type === "settle")).toBe(true)
    expect(h.canvas.style.transform).toBe("")
    h.handle.dispose()
  })

  test("mouse notch wheels route to worker glide; horizontal and ctrl-zoom wheels pass through", () => {
    const h = setupScrollHost()
    h.fire("wheel", { deltaX: 0, deltaY: 3, deltaMode: 1, timeStamp: 100, ctrlKey: false, shiftKey: false })
    expect(h.calls).toEqual([{ type: "glide", value: 3 }])

    const horiz = h.fire("wheel", {
      deltaX: 20,
      deltaY: 2,
      deltaMode: 0,
      timeStamp: 120,
      ctrlKey: false,
      shiftKey: false,
    })
    expect(horiz.prevented).toBe(false)
    const zoom = h.fire("wheel", {
      deltaX: 0,
      deltaY: -10,
      deltaMode: 0,
      timeStamp: 140,
      ctrlKey: true,
      shiftKey: false,
    })
    expect(zoom.prevented).toBe(false)
    expect(h.calls.length).toBe(1)
    h.handle.dispose()
  })

  test("switching to alternate screen resets worker smooth scroll and forwards app wheel input", () => {
    const h = setupScrollHost()
    h.fire("wheel", { deltaX: 0, deltaY: -10, deltaMode: 0, timeStamp: 100, ctrlKey: false, shiftKey: false })
    h.setState({ screen: "alternate" })
    h.fire("wheel", {
      deltaX: 0,
      deltaY: -20,
      deltaMode: 0,
      timeStamp: 120,
      ctrlKey: false,
      shiftKey: false,
      clientX: 40,
      clientY: 60,
    })
    expect(h.calls).toEqual([{ type: "smooth", value: -0.5 }, { type: "reset" }])
    expect(h.inputs).toEqual(["\x1b[A\x1b[A\x1b[A"])
    h.handle.dispose()
  })

  test("touch swipe forwards smooth scroll deltas and settles on touchend; dispose removes listeners", () => {
    const h = setupScrollHost()
    h.fire("touchstart", { touches: [{ clientX: 50, clientY: 200 }] })
    h.fire("touchmove", { touches: [{ clientX: 50, clientY: 197 }] })
    expect(h.calls).toEqual([])
    h.fire("touchmove", { touches: [{ clientX: 50, clientY: 190 }] })
    expect(h.calls).toEqual([{ type: "smooth", value: 0.5 }])
    h.fire("touchend", {})
    expect(h.calls).toEqual([{ type: "smooth", value: 0.5 }, { type: "settle" }])

    h.handle.dispose()
    expect(h.calls.at(-1)).toEqual({ type: "reset" })
    expect([...h.listeners.values()].every((list) => list.length === 0)).toBe(true)
  })
})
