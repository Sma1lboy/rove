export type SnapshotModifier = "shift" | "control" | "option" | "command"

export interface SnapshotSettings {
  readonly enabled: boolean
  readonly modifier: SnapshotModifier
  readonly includeText: boolean
  readonly sound: boolean
}

export interface SnapshotWindow {
  readonly windowId: number
  readonly app: string
  readonly bundleId: string
  readonly title: string
  readonly text?: string
  readonly textTruncated?: boolean
  readonly textError?: "accessibility" | "private"
}

export interface SnapshotCapture {
  readonly app: string
  readonly png: Uint8Array
  readonly imageName: string
  readonly notes?: { readonly name: string; readonly markdown: string }
}

export const DEFAULTS: SnapshotSettings = { enabled: false, modifier: "shift", includeText: true, sound: true }
const MODIFIERS: readonly SnapshotModifier[] = ["shift", "control", "option", "command"]

export function cleanSettings(raw: unknown): SnapshotSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof SnapshotSettings, unknown>>
  const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d)
  return {
    enabled: bool(r.enabled, DEFAULTS.enabled),
    modifier: MODIFIERS.includes(r.modifier as SnapshotModifier) ? (r.modifier as SnapshotModifier) : DEFAULTS.modifier,
    includeText: bool(r.includeText, DEFAULTS.includeText),
    sound: bool(r.sound, DEFAULTS.sound),
  }
}

export function slug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
}

export const fileStem = (w: Pick<SnapshotWindow, "app" | "bundleId">): string =>
  slug(w.app) || slug(w.bundleId.split(".").pop() ?? "") || "window"

export function snapshotNotes(w: SnapshotWindow, at: Date): string | undefined {
  if (!w.text) return undefined
  const lines = [
    `# ${w.app}${w.title ? ` — ${w.title}` : ""}`,
    "",
    `App: ${w.app}${w.bundleId ? ` (${w.bundleId})` : ""}`,
    ...(w.title ? [`Window: ${w.title}`] : []),
    `Captured: ${at.toISOString()}`,
    "",
    `Accessibility tree of the window (role: text, indented by depth${w.textTruncated ? "; truncated" : ""}):`,
    "",
    "```",
    w.text.trimEnd(),
    "```",
    "",
  ]
  return lines.join("\n")
}
