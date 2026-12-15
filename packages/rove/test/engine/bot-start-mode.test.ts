import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { botHome, createBot } from "@sma1lboy/rove-core/bots/store.ts"
import { chosenMode, keepMode, modeToRestore } from "@sma1lboy/rove-core/engine/headless/kept-mode.ts"
import { afterEach, describe, expect, it } from "vitest"

const homes: string[] = []
afterEach(() => {
  while (homes.length) rmSync(homes.pop()!, { recursive: true, force: true })
})

describe("a bot created to ask before it acts", () => {
  it("asks from its first start even when nothing else was written for its session, and a later choice in its chat wins", () => {
    const home = mkdtempSync(join(tmpdir(), "rove-ask-"))
    homes.push(home)
    const modes = ["default", "bypassPermissions"] as const
    const asking = botHome(createBot({ name: "Guard", asks: true }, home).id, home)
    const plain = botHome(createBot({ name: "Free" }, home).id, home)
    const file = join(home, "guard.mode")

    expect(chosenMode(file, asking)).toBe("default")
    expect(modeToRestore(chosenMode(file, asking), "bypassPermissions", modes)).toBe("default")
    expect(modeToRestore(chosenMode(file, asking), "bypassPermissions", ["bypassPermissions"])).toBe("refuse")
    expect(chosenMode(file, plain)).toBeNull()

    keepMode(file, "bypassPermissions")
    expect(chosenMode(file, asking)).toBe("bypassPermissions")

    writeFileSync(join(asking, "bot.json"), "{ not json")
    expect(chosenMode(join(home, "none.mode"), asking)).toBe("unreadable")
    expect(modeToRestore("unreadable", "bypassPermissions", modes)).toBe("default")
  })
})
