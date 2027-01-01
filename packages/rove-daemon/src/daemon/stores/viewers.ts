import { PANEL_VIEWS } from "../contracts/panel-target.ts"

export type ViewerSurface = "tui" | "web" | "phone"

export interface ViewerInfo {
  readonly surface: ViewerSurface
  readonly panel: boolean
  readonly panelOpen?: boolean
  readonly panelClosed?: readonly string[]
  readonly narrow?: boolean
  readonly local: boolean
  readonly nativeBrowser?: boolean
  readonly localProxy?: boolean
}

export interface Viewer extends ViewerInfo {
  readonly viewer: string
  readonly taskId: string
  readonly tabId?: string
}

export const onPhone = (viewer: ViewerInfo): boolean => viewer.surface === "web" && viewer.narrow === true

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
  const closed = PANEL_VIEWS.filter((view) => Array.isArray(payload.panelClosed) && payload.panelClosed.includes(view))
  const narrow = flag("narrow")
  const local = flag("local") ?? surface === "tui"
  const nativeBrowser = surface === "web" && local ? flag("nativeBrowser") : undefined
  const localProxy = surface === "web" ? flag("localProxy") : undefined
  return {
    surface,
    panel: surface === "web" && flag("panel") === true,
    ...(panelOpen !== undefined ? { panelOpen } : {}),
    ...(closed.length > 0 ? { panelClosed: closed } : {}),
    ...(narrow !== undefined ? { narrow } : {}),
    local,
    ...(nativeBrowser !== undefined ? { nativeBrowser } : {}),
    ...(localProxy !== undefined ? { localProxy } : {}),
  }
}
