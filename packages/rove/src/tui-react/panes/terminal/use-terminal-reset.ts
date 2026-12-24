import { useLayoutEffect, useRef } from "react"
import type { TaskPty } from "../../../tui/panes/terminal/pty"
import { useT } from "../../i18n"
import { useLatest } from "../../lib/use-latest"
import type { DialogContext } from "../../ui/dialog"
import { DialogConfirm } from "../../ui/dialog-confirm"

export function useTerminalReset(args: {
  readonly pty: TaskPty | null
  readonly acquireError: string | null
  readonly machine: string | undefined
  readonly cwd: string | null | undefined
  readonly taskId: string | null | undefined
  readonly bodyGeometry: { cols: number; rows: number } | null
  readonly forceReacquire: (
    cwd: string,
    taskId: string,
    geometry: { cols: number; rows: number },
    expected?: TaskPty,
  ) => void
  readonly dialog: DialogContext
}): () => void {
  const t = useT()
  const resetTaskIdRef = useLatest(args.taskId)
  const resetCwdRef = useLatest(args.cwd)
  const mountedRef = useRef(true)
  useLayoutEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  return (): void => {
    if (!args.pty && !args.acquireError) return
    const ptyAtClick = args.pty
    const cwdAtClick = args.cwd
    const taskIdAtClick = args.taskId
    const geometryAtClick = args.bodyGeometry
    if (!cwdAtClick || !taskIdAtClick || !geometryAtClick) return
    if (!ptyAtClick || args.machine) {
      args.forceReacquire(cwdAtClick, taskIdAtClick, geometryAtClick)
      return
    }
    void DialogConfirm.show(args.dialog, t("terminal.reset.title"), t("terminal.reset.body"), "cancel").then((ok) => {
      if (ok !== true || !mountedRef.current) return
      if (resetTaskIdRef.current !== taskIdAtClick || resetCwdRef.current !== cwdAtClick) return
      args.forceReacquire(cwdAtClick, taskIdAtClick, geometryAtClick, ptyAtClick)
    })
  }
}
