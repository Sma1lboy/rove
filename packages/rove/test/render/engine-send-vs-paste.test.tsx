/** @jsxImportSource @opentui/react */

import { afterEach, describe, expect, test } from "bun:test"
import { initialShellTabs } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { resolveConflictsAction } from "../../src/tui-react/workspace/actions/use-resolve-conflicts"
import {
  buildEnginePaste,
  buildEngineSend,
  useTabHandoffs,
} from "../../src/tui-react/workspace/tabs/hooks/use-tab-handoffs"
import { _resetDefaultPtyRegistry, getDefaultPtyRegistry } from "../../src/tui/panes/terminal/registry"
import { renderComponent } from "./harness"

type Op = { readonly op: "paste" | "write"; readonly text: string }

function harness() {
  const ops: Op[] = []
  const fakePty = {
    killed: false,
    paste: (text: string) => void ops.push({ op: "paste", text }),
    write: (text: string) => void ops.push({ op: "write", text }),
  }
  const io = {
    stateRef: { current: { activeId: "tab-1", tabs: [{ id: "tab-1", kind: "engine" }] } },
    propsRef: { current: { taskId: "T1", worktree: "/wt/a" } },
    engineTabSpawnRef: { current: () => ({}) },
  } as never
  const reg = getDefaultPtyRegistry() as unknown as { get: (k: string) => unknown }
  const realGet = reg.get.bind(reg)
  reg.get = (key: string) => (key === "T1::tab-1" ? fakePty : realGet(key))
  return { ops, io }
}

afterEach(() => {
  _resetDefaultPtyRegistry()
})

describe("engine send vs paste", () => {
  test("Resolve conflicts reports failed delivery when only a shell tab remains", async () => {
    const errors: string[] = []
    const send = buildEngineSend({
      stateRef: { current: initialShellTabs("/bin/sh") },
      propsRef: { current: { taskId: "T1", worktree: "/wt/a" } },
      engineTabSpawnRef: {
        current: () => {
          throw new Error("unexpected engine spawn")
        },
      },
    })
    await resolveConflictsAction({
      worktree: "/wt/a",
      sendToEngineFn: { current: send },
      selectedWorktreeRef: { current: "/wt/a" },
      notifyError: (message) => {
        errors.push(message)
      },
      t: (key) => key,
      getBranch: () => "feature",
      readOperation: () => "merge",
      readConflicts: async () => ["a.txt"],
    })("T1")
    expect(errors).toEqual(["files.toast.conflictSendFailed"])
  })

  test("both answer false when the task has no engine tab — `ctrl+w` on the last one", () => {
    const { ops, io } = harness()
    const state = io as unknown as { stateRef: { current: { activeId: string; tabs: unknown[] } } }
    state.stateRef.current = { activeId: "tab-2", tabs: [{ id: "tab-2", kind: "command" }] }
    expect(buildEngineSend(io)("PR PROMPT")).toBe(false)
    expect(buildEnginePaste(io)("@src/a.ts")).toBe(false)
    expect(ops).toEqual([])
  })
})

describe("useTabHandoffs", () => {
  test("hands the parent an engine send/paste pair that reports delivery", async () => {
    const { ops, io } = harness()
    const handed: { send?: (text: string) => boolean; paste?: (text: string) => boolean } = {}
    let openedEditor = false
    let openedDiff = false
    const props = {
      taskId: "T1",
      worktree: "/wt/a",
      onEngineSendReady: (fn: (text: string) => boolean) => {
        handed.send = fn
      },
      onEnginePasteReady: (fn: (text: string) => boolean) => {
        handed.paste = fn
      },
      onEditorTabReady: () => {
        openedEditor = true
      },
      onDiffTabReady: () => {
        openedDiff = true
      },
    }
    const full = {
      ...(io as object),
      propsRef: { current: props },
      update: () => {},
      bumpResetToken: () => {},
    } as never

    function Host() {
      useTabHandoffs(full)
      return <text>handoffs</text>
    }
    await renderComponent(<Host />, { width: 30, height: 4 })

    expect(openedEditor).toBe(true)
    expect(openedDiff).toBe(true)
    expect(handed.send?.("PROMPT")).toBe(true)
    expect(handed.paste?.("@a.ts")).toBe(true)
    expect(ops).toEqual([
      { op: "paste", text: "PROMPT" },
      { op: "write", text: "\r" },
      { op: "paste", text: "@a.ts" },
    ])
  })
})
