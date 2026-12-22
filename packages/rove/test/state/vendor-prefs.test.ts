import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  getGlobalDefaultVendor,
  getLastActiveVendor,
  getLastEnginePick,
  resolvePreferredVendor,
  setGlobalDefaultVendor,
  setLastActiveVendor,
  setLastEnginePick,
} from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import { setPersistedString } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { patchStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

let tmpHome: string
let originalHome: string | undefined

beforeEach(() => {
  tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "rove-vendor-prefs-"))
  originalHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = tmpHome
})

afterEach(() => {
  if (originalHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = originalHome
  fs.rmSync(tmpHome, { recursive: true, force: true })
})

describe("vendor preference layers", () => {
  test("the last pick wins over the global default, in every project", () => {
    setGlobalDefaultVendor("claude")
    setLastActiveVendor("codex")
    expect(resolvePreferredVendor()).toBe("codex")
  })

  test("setting the default in Settings is the newest pick", () => {
    setLastActiveVendor("codex")
    setGlobalDefaultVendor("copilot")
    expect(resolvePreferredVendor()).toBe("copilot")
  })

  test("legacy lastSelectedVendor backs the global default until defaultVendor is set", () => {
    setPersistedString("lastSelectedVendor", "codex")
    expect(getGlobalDefaultVendor()).toBe("codex")
    expect(resolvePreferredVendor()).toBe("codex")
    setGlobalDefaultVendor("copilot")
    expect(getGlobalDefaultVendor()).toBe("copilot")
  })

  test("a contrib engine is remembered as the last pick and wins over the global default", () => {
    setGlobalDefaultVendor("claude")
    setLastActiveVendor("antigravity")
    expect(getLastActiveVendor()).toBe("antigravity")
    expect(resolvePreferredVendor()).toBe("antigravity")
  })

  test("a corrupt last pick falls through to the global default", () => {
    setGlobalDefaultVendor("codex")
    setPersistedString("lastActiveVendor", "gpt9-typo")
    expect(getLastActiveVendor()).toBeUndefined()
    expect(resolvePreferredVendor()).toBe("codex")
  })
})

describe("a disabled engine is not offered by any layer", () => {
  function setDisabled(ids: readonly string[]): void {
    patchStateFile({ disabledEngineIds: [...ids] })
  }

  test("the last-active entry falls through when that engine is off", () => {
    setGlobalDefaultVendor("copilot")
    setLastActiveVendor("codex")
    setDisabled(["codex"])

    expect(getLastActiveVendor()).toBeUndefined()
    expect(resolvePreferredVendor()).toBe("copilot")
  })

  test("the global default falls through too, down to the first engine left on", () => {
    setGlobalDefaultVendor("codex")
    setDisabled(["codex", "claude"])

    expect(getGlobalDefaultVendor()).toBeUndefined()
    expect(resolvePreferredVendor()).toBe("copilot")
  })

  test("switching it back on restores the stored preference untouched", () => {
    setLastActiveVendor("codex")
    setDisabled(["codex"])
    expect(resolvePreferredVendor()).not.toBe("codex")
    setDisabled([])
    expect(resolvePreferredVendor()).toBe("codex")
  })
})

describe("the last model and effort are kept per engine", () => {
  test("each engine recalls its own pick, and a pick back to defaults forgets it", () => {
    setLastEnginePick("claude", { model: "opus", modelEffort: "high" })
    setLastEnginePick("codex", { model: "gpt-5" })
    expect(getLastEnginePick("claude")).toEqual({ model: "opus", modelEffort: "high" })
    expect(getLastEnginePick("codex")).toEqual({ model: "gpt-5" })

    setLastEnginePick("claude", { model: " ", modelEffort: "" })
    expect(getLastEnginePick("claude")).toEqual({})
    expect(getLastEnginePick("codex")).toEqual({ model: "gpt-5" })
  })

  test("a malformed stored entry recalls nothing", () => {
    patchStateFile({ lastEnginePicks: { claude: "opus", codex: { model: 7, modelEffort: "low" } } })
    expect(getLastEnginePick("claude")).toEqual({})
    expect(getLastEnginePick("codex")).toEqual({ modelEffort: "low" })
  })
})
