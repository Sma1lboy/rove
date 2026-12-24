import type { ModSetting } from "@sma1lboy/rove-daemon/mods/manifest.ts"

export interface ModSettingRowView {
  readonly key: string
  readonly label: string
  readonly type: ModSetting["type"]
  readonly options: readonly string[]
  readonly defaultValue: string
  readonly value: string
  readonly defaulted: boolean
}

export function modSettingRows(schema: readonly ModSetting[], values: Record<string, string>): ModSettingRowView[] {
  return schema.map((setting) => {
    const stored = values[setting.key]
    const defaultValue = setting.default ?? ""
    return {
      key: setting.key,
      label: setting.label,
      type: setting.type,
      options: setting.options ?? [],
      defaultValue,
      value: stored ?? defaultValue,
      defaulted: stored === undefined,
    }
  })
}

export function displaySettingValue(row: Pick<ModSettingRowView, "type" | "value">): string {
  if (row.type !== "secret" || row.value === "") return row.value
  return "••••••••"
}

export function isBooleanOn(value: string): boolean {
  return value !== "" && value !== "0" && value.toLowerCase() !== "false"
}

export function nextEnumValue(options: readonly string[], current: string): string {
  if (options.length === 0) return current
  const i = options.indexOf(current)
  return options[(i + 1) % options.length] as string
}

export function toggledBooleanValue(row: ModSettingRowView): string {
  if (!isBooleanOn(row.value)) return "1"
  return isBooleanOn(row.defaultValue) ? "0" : ""
}

export function normalizeNumberInput(raw: string): string | null {
  const trimmed = raw.trim()
  if (trimmed === "") return ""
  const n = Number(trimmed)
  return Number.isFinite(n) ? String(n) : null
}
