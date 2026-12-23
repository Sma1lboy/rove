import { useEffect, useMemo, useState } from "react"
import { FILES_OPEN_KEY } from "../../../state/files-pane.ts"
import type { FocusContextValue } from "../../context/focus"
import type { KVContext } from "../../context/kv"
import { useLatest } from "../../lib/use-latest"

export type FilesPane = {
  readonly open: boolean
  toggle: () => void
}

export type FilesPaneActions = {
  readonly onOpenFile: (relPath: string) => void
  readonly onOpenDiff: (relPath: string, base?: string) => void
  readonly onMention: (relPath: string) => void
}

export function useFilesPaneActions(actions: FilesPaneActions): FilesPaneActions {
  const latest = useLatest(actions)
  return useMemo(
    () => ({
      onOpenFile: (relPath) => latest.current.onOpenFile(relPath),
      onOpenDiff: (relPath, base) => latest.current.onOpenDiff(relPath, base),
      onMention: (relPath) => latest.current.onMention(relPath),
    }),
    [],
  )
}

export function useFilesPane(deps: {
  kv: KVContext
  focus: FocusContextValue
  narrow: boolean
  onTooNarrow: () => void
}): FilesPane {
  const { kv, focus, narrow } = deps
  const latest = useLatest(deps)
  const [open, setOpen] = useState(() => kv.get(FILES_OPEN_KEY, false) === true)

  function toggle(): void {
    if (narrow) {
      deps.onTooNarrow()
      return
    }
    const next = !open
    setOpen(next)
    kv.set(FILES_OPEN_KEY, next)
    if (!next && focus.focused === "files") focus.setFocused("workspace")
  }

  useEffect(() => {
    if (focus.focused !== "files") return
    if (latest.current.narrow) latest.current.onTooNarrow()
    else setOpen(true)
  }, [focus.focused])

  return { open, toggle }
}
