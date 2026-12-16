import { describe, expect, test } from "bun:test"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { FocusContextValue } from "../../src/tui-react/context/focus"
import { useFileOpenActions } from "../../src/tui-react/workspace/hooks/use-file-open-actions"

type DiffTabCall = { relPath: string; label: string; base?: string }

function harness() {
  const diffTabs: DiffTabCall[] = []
  const api = useFileOpenActions({
    orch: { reportUiEvent: () => {} } as unknown as RemoteOrchestrator,
    worktree: "/wt/a",
    selectedId: "task-a",
    focus: { setFocused: () => {} } as unknown as FocusContextValue,
    openEditorTabFn: { current: null },
    openDiffTabFn: {
      current: (relPath: string, label: string, base?: string) => {
        diffTabs.push({ relPath, label, base })
      },
    },
    selectedWorktreeRef: { current: "/wt/a" },
  })
  return { api, diffTabs }
}

describe("openDiff", () => {
  test("labels a directory pathspec with the directory itself, not an empty leaf", () => {
    const h = harness()
    h.api.openDiff("src/tui-react/")
    expect(h.diffTabs).toEqual([{ relPath: "src/tui-react/", label: "src/tui-react/", base: undefined }])
  })

  test('labels the whole-worktree pathspec "all", not "."', () => {
    const h = harness()
    h.api.openDiff(".", "origin/main")
    expect(h.diffTabs).toEqual([{ relPath: ".", label: "all", base: "origin/main" }])
  })
})
