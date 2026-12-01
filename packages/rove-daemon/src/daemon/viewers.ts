export type ViewerSurface = "tui" | "web" | "phone"

export interface ViewerInfo {
  readonly surface: ViewerSurface
  readonly panel: boolean
  readonly panelOpen?: boolean
  readonly narrow?: boolean
  readonly local: boolean
}

export interface Viewer extends ViewerInfo {
  readonly viewer: string
  readonly taskId: string
  readonly tabId?: string
}

const SURFACES: readonly string[] = ["tui", "web", "phone"]

export function parseViewerInfo(payload: Record<string, unknown>, viewer: string): ViewerInfo {
  const surface =
    typeof payload.surface === "string" && SURFACES.includes(payload.surface)
      ? (payload.surface as ViewerSurface)
      : viewer === ""
        ? "tui"
        : "web"
  const flag = (key: string) => (typeof payload[key] === "boolean" ? (payload[key] as boolean) : undefined)
  const panelOpen = flag("panelOpen")
  const narrow = flag("narrow")
  return {
    surface,
    panel: surface === "web" && flag("panel") === true,
    ...(panelOpen !== undefined ? { panelOpen } : {}),
    ...(narrow !== undefined ? { narrow } : {}),
    local: flag("local") ?? surface === "tui",
  }
}
