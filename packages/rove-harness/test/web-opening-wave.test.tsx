// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { DitherWave } from "rove-web/src/ui/brand/dither-wave.tsx"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
})
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const NOW = Date.parse("2026-12-31T08:00:00.000Z")
let root: ReturnType<typeof createRoot>
let host: HTMLDivElement
let drawn = 0

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date", "setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] })
  drawn = 0
  const image = (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) })
  const ink = { createImageData: image, clearRect() {}, putImageData: () => void drawn++ }
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ink as never)
  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const open = (id: string, age: number) =>
  act(async () => root.render(<DitherWave id={id} createdAt={new Date(NOW - age).toISOString()} />))

test("the wave of a new session plays at once, although no terminal has drawn anything", async () => {
  await open("on-chat", 400)
  vi.advanceTimersByTime(100)
  expect(drawn).toBeGreaterThan(0)
})

test("a session that is shown too late gets no wave, not then and not afterwards", async () => {
  await open("late", 6000)
  vi.advanceTimersByTime(30_000)
  expect(host.querySelector("canvas")).toBeNull()
  expect(drawn).toBe(0)
})
