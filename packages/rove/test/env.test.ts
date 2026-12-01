import { homedir } from "node:os"
import { homeDir, kvStatePath, roveSettingsDir, roveStateDir } from "@sma1lboy/rove-core/env.ts"
import { afterEach, describe, expect, test } from "vitest"

const ORIGINAL = {
  ROVE_HOME_DIR: process.env.ROVE_HOME_DIR,
}

function restore(key: keyof typeof ORIGINAL): void {
  const value = ORIGINAL[key]
  if (value === undefined) Reflect.deleteProperty(process.env, key)
  else process.env[key] = value
}

afterEach(() => {
  for (const key of Object.keys(ORIGINAL) as (keyof typeof ORIGINAL)[]) restore(key)
})

describe("startupible environment access", () => {
  test("ROVE_HOME_DIR wins and product data uses the canonical Rove layout", () => {
    process.env.ROVE_HOME_DIR = "/rove-home"

    expect(homeDir()).toBe("/rove-home")
    expect(roveStateDir()).toBe("/rove-home/.rove")
    expect(roveSettingsDir()).toBe("/rove-home/.rove/settings")
    expect(kvStatePath()).toBe("/rove-home/.config/rove/state.json")
  })

  test("an empty HOME_DIR means unset, never a relative state root", () => {
    process.env.ROVE_HOME_DIR = ""
    expect(homeDir()).toBe(homedir())
    expect(roveStateDir()).toBe(`${homedir()}/.rove`)
    expect(kvStatePath()).toBe(`${homedir()}/.config/rove/state.json`)
  })
})
