import {
  type PluginSettingRowView,
  displaySettingValue,
  isBooleanOn,
  nextEnumValue,
  normalizeNumberInput,
  pluginSettingRows,
  toggledBooleanValue,
} from "@sma1lboy/rove-client/lib/plugin-settings-core.ts"
import type { PluginSetting } from "@sma1lboy/rove-daemon/plugins/manifest"
import { describe, expect, it } from "vitest"

const SOUND: PluginSetting = {
  key: "ROVE_NOTIFY_SOUND",
  label: "Sound",
  type: "enum",
  options: ["ping", "glass"],
  default: "ping",
}
const QUIET: PluginSetting = { key: "ROVE_NOTIFY_QUIET", label: "Quiet hours", type: "boolean" }
const TITLE: PluginSetting = { key: "ROVE_NOTIFY_TITLE", label: "Title", type: "string" }
const DELAY: PluginSetting = { key: "ROVE_NOTIFY_DELAY", label: "Delay (ms)", type: "number", default: "500" }
const SCHEMA: readonly PluginSetting[] = [SOUND, QUIET, TITLE, DELAY]

const rowFor = (setting: PluginSetting, values: Record<string, string> = {}): PluginSettingRowView =>
  pluginSettingRows([setting], values)[0] as PluginSettingRowView

describe("pluginSettingRows", () => {
  it("shows the stored value, and falls back to the manifest default as defaulted", () => {
    const rows = pluginSettingRows(SCHEMA, { ROVE_NOTIFY_SOUND: "glass" })
    expect(rows.map((r) => [r.key, r.value, r.defaulted])).toEqual([
      ["ROVE_NOTIFY_SOUND", "glass", false],
      ["ROVE_NOTIFY_QUIET", "", true],
      ["ROVE_NOTIFY_TITLE", "", true],
      ["ROVE_NOTIFY_DELAY", "500", true],
    ])
  })

  it("treats a stored empty string as set, not defaulted", () => {
    expect(rowFor(DELAY, { ROVE_NOTIFY_DELAY: "" })).toMatchObject({ value: "", defaulted: false, defaultValue: "500" })
  })

  it("renders nothing for a plugin that declares no settings", () => {
    expect(pluginSettingRows([], { STRAY: "1" })).toEqual([])
  })
})

describe("nextEnumValue", () => {
  it("wraps through the options", () => {
    expect(nextEnumValue(["a", "b", "c"], "b")).toBe("c")
    expect(nextEnumValue(["a", "b", "c"], "c")).toBe("a")
  })

  it("starts at the first option when the stored value is off-list", () => {
    expect(nextEnumValue(["a", "b"], "gone")).toBe("a")
  })

  it("is a no-op with no options to cycle", () => {
    expect(nextEnumValue([], "x")).toBe("x")
  })
})

describe("boolean settings", () => {
  it("reads absent and explicit falsy tokens as off", () => {
    expect(isBooleanOn("")).toBe(false)
    expect(isBooleanOn("0")).toBe(false)
    expect(isBooleanOn("false")).toBe(false)
    expect(isBooleanOn("1")).toBe(true)
    expect(isBooleanOn("yes")).toBe(true)
  })

  it("turning off removes the key when the default is not truthy", () => {
    expect(toggledBooleanValue(rowFor(QUIET, { ROVE_NOTIFY_QUIET: "1" }))).toBe("")
  })

  it("turning off writes an explicit 0 when the default would flip it back on", () => {
    const optOut: PluginSetting = { key: "K", label: "K", type: "boolean", default: "1" }
    const row = rowFor(optOut)
    expect(row.value).toBe("1")
    expect(toggledBooleanValue(row)).toBe("0")
  })

  it("turning on always writes 1", () => {
    expect(toggledBooleanValue(rowFor(QUIET))).toBe("1")
  })
})

describe("normalizeNumberInput", () => {
  it("accepts integers, decimals, and negatives", () => {
    expect(normalizeNumberInput(" 42 ")).toBe("42")
    expect(normalizeNumberInput("1.50")).toBe("1.5")
    expect(normalizeNumberInput("-3")).toBe("-3")
  })

  it("treats empty input as a clear", () => {
    expect(normalizeNumberInput("   ")).toBe("")
  })

  it("rejects anything else", () => {
    expect(normalizeNumberInput("500ms")).toBeNull()
    expect(normalizeNumberInput("NaN")).toBeNull()
    expect(normalizeNumberInput("Infinity")).toBeNull()
  })
})

describe("displaySettingValue", () => {
  it("never returns any part of a stored secret", () => {
    const token = "sk-live-51H8xQ2eZvKYlo"
    const shown = displaySettingValue({ type: "secret", value: token })
    expect(shown).toBe("••••••••")
  })

  it("hides length, so two different keys look identical", () => {
    expect(displaySettingValue({ type: "secret", value: "x" })).toBe(
      displaySettingValue({ type: "secret", value: "x".repeat(64) }),
    )
  })

  it("leaves an unset secret unset rather than claiming one is configured", () => {
    expect(displaySettingValue({ type: "secret", value: "" })).toBe("")
  })

  it("shows every other type verbatim", () => {
    expect(displaySettingValue({ type: "string", value: "plain" })).toBe("plain")
    expect(displaySettingValue({ type: "number", value: "24" })).toBe("24")
    expect(displaySettingValue({ type: "enum", value: "fast" })).toBe("fast")
  })
})
