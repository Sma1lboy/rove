import { dotsGlyph, litDots } from "@/tui/lib/status-dots"
import { expect, test } from "vitest"

test("each state is one braille cell, idle draws nothing, and work always lights something", () => {
  const glyph = (look: "idle" | "done" | "error" | "waiting" | "paused") => dotsGlyph(litDots(look, 0))
  expect(glyph("idle")).toBe("⠀")
  expect(glyph("waiting")).toBe("⠿")
  expect(glyph("paused")).toBe("⠶")
  expect(glyph("error")).toBe("⠭")
  expect(glyph("done")).toBe("⠞")
  const working = new Set(Array.from({ length: 12 }, (_, step) => dotsGlyph(litDots("working", step * 160))))
  expect(working.size).toBe(6)
  for (const frame of working) expect([...frame]).toHaveLength(1)
})
