import { useRef } from "react"
import type { TaskPtyLike } from "../../../tui/panes/terminal/pty-types"

type PointerEvent = {
  button: number
  x: number
  y: number
  modifiers?: { shift: boolean; alt: boolean; ctrl: boolean }
}

export function useTerminalPointerForward(opts: {
  pty: TaskPtyLike | null
  bodyEl: { screenX: number; screenY: number } | null
  scrollBy: (lines: number) => void
}) {
  const { pty, bodyEl, scrollBy } = opts
  const mouseOwnedByApp = useRef(false)

  const paneCell = (screenX: number, screenY: number, body: { screenX: number; screenY: number }) => ({
    col: Math.max(1, screenX - body.screenX + 1),
    row: Math.max(1, screenY - body.screenY + 1),
  })

  const scrollFromPointer = (lines: number, screenX: number, screenY: number, shift = false): boolean => {
    if (lines === 0) return false
    const direction = lines < 0 ? "up" : "down"
    if (pty && !pty.killed && bodyEl) {
      const { col, row } = paneCell(screenX, screenY, bodyEl)
      if (pty.wheel(direction, col, row, shift)) {
        for (let i = 1; i < Math.abs(lines); i++) pty.wheel(direction, col, row, shift)
        return true
      }
    }
    scrollBy(lines)
    return false
  }

  const forwardMouse = (kind: "down" | "up" | "drag", evt: PointerEvent): boolean => {
    if (kind === "down") mouseOwnedByApp.current = false
    if (!pty || pty.killed || !bodyEl) return false
    if (kind !== "down" && !mouseOwnedByApp.current) return false
    if (evt.modifiers?.shift) return false
    if (evt.button !== 0 && evt.button !== 1 && evt.button !== 2) return kind !== "down" && mouseOwnedByApp.current
    const { col, row } = paneCell(evt.x, evt.y, bodyEl)
    const forwarded = pty.click(kind, evt.button, col, row, evt.modifiers)
    if (kind === "down") mouseOwnedByApp.current = forwarded
    return forwarded || mouseOwnedByApp.current
  }

  const lastHoverCell = useRef("")
  const forwardHover = (evt: PointerEvent): void => {
    if (!pty || pty.killed || !bodyEl || evt.modifiers?.shift) return
    const { col, row } = paneCell(evt.x, evt.y, bodyEl)
    const cell = `${col},${row}`
    if (cell === lastHoverCell.current) return
    lastHoverCell.current = cell
    pty.click("move", 0, col, row, evt.modifiers)
  }

  return { scrollFromPointer, forwardMouse, forwardHover }
}
