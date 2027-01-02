import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { editMemory, readMemory } from "@sma1lboy/rove-core/bots/bot-files.ts"
import { dropLook, keepLook, lookStands, readLook } from "@sma1lboy/rove-core/bots/home/open-look.ts"
import { noteOpen } from "@sma1lboy/rove-core/bots/home/unfinished.ts"
import { createBot } from "@sma1lboy/rove-core/bots/store.ts"
import { expect, it } from "vitest"

const HOUR = 60 * 60_000
const T = new Date(2026, 11, 25, 9, 0).getTime()

it("a quiet look holds for the day, until the list, the owner or a named time changes it", () => {
  const home = mkdtempSync(join(tmpdir(), "rove-open-look-"))
  try {
    const { id } = createBot({ name: "Scout" }, home)
    const add = (entry: string, at?: number) =>
      editMemory(id, "open", (text) => noteOpen(text, entry, T - 2 * HOUR, at ? { at } : {}), home)
    const stands = (now: number, backAt?: number) =>
      lookStands(readMemory(id, "open", home).text, readLook(id, home), now, backAt)

    add("Essay; written")
    expect(stands(T)).toBe(false)
    keepLook(id, T, home)
    expect(stands(T + 10 * HOUR)).toBe(true)
    expect(stands(T + 24 * HOUR)).toBe(false)
    expect(stands(T + 6 * HOUR, T - HOUR)).toBe(true)
    expect(stands(T + 6 * HOUR, T + 5 * HOUR)).toBe(false)

    add("Poster", T + 3 * HOUR)
    expect(stands(T + HOUR)).toBe(false)
    keepLook(id, T, home)
    expect(stands(T + 2 * HOUR)).toBe(true)
    expect(stands(T + 3 * HOUR)).toBe(false)
    keepLook(id, T + 3 * HOUR, home)
    expect(stands(T + 4 * HOUR)).toBe(true)

    dropLook(id, home)
    expect(stands(T + 4 * HOUR)).toBe(false)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})
