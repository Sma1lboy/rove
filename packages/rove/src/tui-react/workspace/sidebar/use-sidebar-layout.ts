import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { SIDEBAR_COLLAPSED_KEY, SIDEBAR_WIDTH_KEY } from "@sma1lboy/rove-core/state/sidebar/sidebar-collapsed.ts"
import { resolveSidebarWidth } from "../../../tui/panes/sidebar/view-core"
import { useKV } from "../../context/kv"
import { useAccessor } from "../../lib/use-accessor"
import { useTerminalSize } from "../../lib/use-terminal-size"

const dragged = createStateCell<number | null>(null, "sidebar-dragged-width")

function storedOverride(raw: unknown): number | null {
  return typeof raw === "number" && Number.isFinite(raw) ? raw : null
}

export interface SidebarWidthHandle {
  readonly width: number
  readonly pinned: boolean
  readonly pin: (width: number) => void
  readonly pinLive: (width: number) => void
  readonly reset: () => void
}

export function useSidebarWidth(): SidebarWidthHandle {
  const kv = useKV()
  const dims = useTerminalSize()
  const override = storedOverride(kv.get(SIDEBAR_WIDTH_KEY, null))
  const live = useAccessor(dragged)
  return {
    width: resolveSidebarWidth(dims.width, live ?? override),
    pinned: override != null || live != null,
    pin: (width: number) => {
      dragged.set(null)
      kv.set(SIDEBAR_WIDTH_KEY, width)
    },
    pinLive: (width: number) => dragged.set(width),
    reset: () => {
      dragged.set(null)
      kv.set(SIDEBAR_WIDTH_KEY, null)
    },
  }
}

export function useSidebarCollapsed(): readonly [boolean, (next: boolean) => void] {
  const kv = useKV()
  return [kv.get(SIDEBAR_COLLAPSED_KEY, false) === true, (next: boolean) => kv.set(SIDEBAR_COLLAPSED_KEY, next)]
}
