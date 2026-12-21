import { join } from "node:path"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { resolveEditorLaunch } from "@sma1lboy/rove-core/lib/node/editor-launch.ts"
import { pathLeaf } from "@sma1lboy/rove-core/lib/node/path-helpers.ts"
import { openExternally } from "@sma1lboy/rove-core/lib/node/process/open-path-external.ts"
import type { RefObject } from "react"
import type { FocusContextValue } from "../../context/focus"
import { tryModFileOpen } from "../actions/mod-file-open"

export type FileOpenActions = {
  openFileInEditor: (relPath: string) => Promise<void>
  openDiff: (relPath: string, base?: string) => void
}

export function useFileOpenActions(deps: {
  orch: RemoteOrchestrator
  worktree: string | null
  selectedId: string | null
  focus: FocusContextValue
  openEditorTabFn: RefObject<((command: readonly string[], label: string) => void) | null>
  openDiffTabFn: RefObject<((relPath: string, label: string, base?: string) => void) | null>
  selectedWorktreeRef: RefObject<string | null>
}): FileOpenActions {
  const { orch, worktree, selectedId, focus, openEditorTabFn, openDiffTabFn, selectedWorktreeRef } = deps

  async function openFileInEditor(relPath: string): Promise<void> {
    const wt = worktree
    if (!wt) return
    const abs = join(wt, relPath)
    orch.reportUiEvent("file.will-open", selectedId ?? undefined, { path: abs })
    const opened = (via: string) => orch.reportUiEvent("file.opened", selectedId ?? undefined, { path: abs, via })
    if (tryModFileOpen(abs)) return opened("mod")
    const openEditorTab = openEditorTabFn.current
    const launch = openEditorTab ? await resolveEditorLaunch(wt, abs) : null
    if (!launch) {
      openExternally(abs)
      return opened("external")
    }
    if (selectedWorktreeRef.current !== wt || openEditorTabFn.current !== openEditorTab) return
    openEditorTab?.(["sh", "-c", launch.command], launch.label)
    opened("editor")
    focus.setFocused("workspace")
  }

  function openDiff(relPath: string, base?: string): void {
    const label = relPath === "." ? "all" : relPath.endsWith("/") ? relPath : pathLeaf(relPath)
    openDiffTabFn.current?.(relPath, label, base)
  }

  return { openFileInEditor, openDiff }
}
