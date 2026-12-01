import { RoveKeymap, findBinding, resetKeymapToDefaults } from "@sma1lboy/rove-client/keys/keybindings.ts"
import { applyKeymapOverrides } from "@sma1lboy/rove-client/keys/keymap-overrides.ts"
import { afterEach, describe, expect, test } from "vitest"

const ID = "sidebar.rename"

describe("resetKeymapToDefaults", () => {
  afterEach(() => resetKeymapToDefaults())

  test("restores a row's chords + hint after an override", () => {
    const row = findBinding(ID)
    expect(row).toBeDefined()
    const defaultKeys = [...row!.keys]
    const defaultHintKeys = row!.hint?.keys

    applyKeymapOverrides(RoveKeymap, [{ id: ID, keys: ["ctrl+r"] }])
    expect([...findBinding(ID)!.keys]).toEqual(["ctrl+r"])
    expect(findBinding(ID)!.hint?.keys).toBe("ctrl+r")

    resetKeymapToDefaults()
    expect([...findBinding(ID)!.keys]).toEqual(defaultKeys)
    expect(findBinding(ID)!.hint?.keys).toBe(defaultHintKeys)
  })

  test("reset between applies yields defaults+latest, never stacked overrides", () => {
    const defaultKeys = [...findBinding(ID)!.keys]

    applyKeymapOverrides(RoveKeymap, [{ id: ID, keys: ["ctrl+r"] }])
    resetKeymapToDefaults()
    applyKeymapOverrides(RoveKeymap, [{ id: ID, keys: ["ctrl+e"] }])
    expect([...findBinding(ID)!.keys]).toEqual(["ctrl+e"])

    resetKeymapToDefaults()
    expect([...findBinding(ID)!.keys]).toEqual(defaultKeys)
  })
})
