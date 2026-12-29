import { expect, test } from "bun:test"
import { cropRect, cutOf, otherPicture, pageIn, watch } from "../src/browser/browser-capture.ts"

test("a picture after a scroll waits until the screen is seen to have changed", async () => {
  const box = { left: 0, top: 0, width: 10, height: 10 }
  const [before, after] = [new Uint8ClampedArray(16).fill(10), new Uint8ClampedArray(16).fill(200)]
  let looks = 0
  const eye = watch(
    () => (++looks > 4 ? after : before),
    () => 0,
  )
  await eye.look(box)
  expect(await eye.settled(box, true)).toBe(true)
  expect(looks).toBe(5)
})

test("the frame's box is cut out in the picture's own pixels, and never past its edge", () => {
  const viewport = { width: 1440, height: 900 }
  const retina = { width: 2880, height: 1800 }
  expect(cropRect({ left: 700, top: 80, width: 720, height: 800 }, viewport, retina)).toEqual({
    x: 1400,
    y: 160,
    width: 1440,
    height: 1600,
  })
  expect(cropRect({ left: 1000, top: -20, width: 720, height: 800 }, viewport, retina)).toEqual({
    x: 2000,
    y: 0,
    width: 880,
    height: 1600,
  })
})

test("a shared window or screen is still cut down to the frame", () => {
  const w = {
    innerWidth: 1440,
    innerHeight: 800,
    outerWidth: 1440,
    outerHeight: 900,
    screenX: 100,
    screenY: 50,
    screen: { width: 1920, height: 1080 },
  }
  const frame = { width: 1920, height: 1080 }
  expect(pageIn("browser", frame, w)).toEqual({ left: 0, top: 0, width: 1440, height: 800 })
  expect(pageIn("window", frame, w)).toEqual({ left: 0, top: 100, width: 1440, height: 900 })
  expect(pageIn("monitor", frame, w)).toEqual({ left: 100, top: 150, width: 1920, height: 1080 })
  expect(pageIn(undefined, frame, w)).toEqual(pageIn("monitor", frame, w))
})

test("a picture counts as new only when the page has moved in it, not for noise", () => {
  const page = Uint8ClampedArray.from({ length: 4000 }, (_, i) => (i % 40 < 8 ? 30 : 255))
  const noisy = page.map((n, i) => (i % 50 === 0 ? n - 3 : n))
  const scrolled = page.map((_, i) => page[(i + 20) % 4000] ?? 0)
  expect(otherPicture(page, noisy)).toBe(false)
  expect(otherPicture(page, scrolled)).toBe(true)
})

test("a cut is the page's rows and columns the marks need, inside the frame's box", () => {
  const box = { left: 700, top: 80, width: 720, height: 800 }
  expect(cutOf(box, { top: 0.25, bottom: 0.5, from: 0, to: 1 })).toEqual({
    left: 700,
    top: 280,
    width: 720,
    height: 200,
  })
  expect(cutOf(box, { top: 0, bottom: 1, from: 0.25, to: 0.75 })).toEqual({
    left: 880,
    top: 80,
    width: 360,
    height: 800,
  })
})
