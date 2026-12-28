/** @jsxImportSource @opentui/react */
import { afterAll, expect, mock, test } from "bun:test"
import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import * as forward from "@sma1lboy/rove-core/machines/forward.ts"
import { joinTaskTabs } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { useFocus } from "../../src/tui-react/context/focus"
import { Terminal } from "../../src/tui-react/panes/terminal/Terminal"
import { type UseEditorHandlesResult, useEditorHandles } from "../../src/tui-react/workspace/hooks/use-editor-handles"
import { setMachineHub } from "../../src/tui-react/workspace/hub-singleton"
import { MockTaskPty } from "../../src/tui/panes/terminal/pty-mock"
import type { TaskPtyOpts } from "../../src/tui/panes/terminal/pty-types"
import { PtyRegistry } from "../../src/tui/panes/terminal/registry"
import { act, renderComponent } from "./harness"

const original = { ...forward }
const asked: unknown[][] = []
mock.module("@sma1lboy/rove-core/machines/forward.ts", () => ({
  ...original,
  requireMachine: (alias: string) => ({ alias }),
  forwardVerb: async (entry: { alias: string }, verb: string, params: object) => {
    asked.push([entry.alias, verb, params])
    return { ok: true, result: verb === "get-task" ? { tabs: [] } : {} }
  },
}))
afterAll(() => void mock.module("@sma1lboy/rove-core/machines/forward.ts", () => original))

const { RemoteTerminalTabs, farTabLabel } = await import("../../src/tui-react/workspace/tabs/remote-terminal-tabs")
const { requestNewTab } = await import("../../src/tui-react/workspace/tabs/terminal-tabs-shared")

class FarPty extends MockTaskPty {
  detached = false
  lostMachine: string | undefined
  constructor(readonly opts: TaskPtyOpts) {
    super(opts)
  }
  detach(): void {
    this.detached = true
  }
  drop(): void {
    this.lostMachine = this.opts.machine
    this.kill()
  }
}

test("F5 on another computer's pane joins it again there, and a dropped link is not called an exit", async () => {
  const ptys: FarPty[] = []
  const registry = new PtyRegistry((opts) => {
    const pty = new FarPty(opts)
    ptys.push(pty)
    return pty
  })
  const { frame, mockInput } = await renderComponent(
    <Terminal cwd="/far/wt" taskId="a::tab-1" machine="studio" command={[]} focused registry={registry} />,
    { width: 110, height: 16, providers: { dialog: true } },
  )
  const press = () =>
    act(async () => {
      mockInput.pressKey("F5")
      await Bun.sleep(20)
    })
  await act(async () => {})
  await press()
  expect(ptys.map((pty) => [pty.opts.machine, pty.killed, pty.detached])).toEqual([
    ["studio", false, true],
    ["studio", false, false],
  ])
  await act(async () => ptys[1].drop())
  expect(await frame()).toContain("lost the connection to studio")
  expect(await frame()).not.toContain("process exited")
  await press()
  expect(ptys).toHaveLength(3)
  expect(await frame()).not.toContain("lost the connection")
  await act(async () => ptys[2].kill())
  expect(await frame()).toContain("process exited on studio")
})

test("New shell on another computer's session opens the shell there", async () => {
  requestNewTab("a", "shell")
  await renderComponent(
    <RemoteTerminalTabs taskId="a" machine="studio" host="studio" worktree="/far/wt" focused={false} />,
    { width: 80, height: 16, providers: { dialog: true } },
  )
  await act(async () => {})
  expect(asked).toContainEqual(["studio", "tab-new", { "task-id": "a", kind: "shell" }])
})

test("a tab put away to save memory on another computer is not marked as ended", () => {
  const [asleep, ended] = joinTaskTabs(
    {
      tabs: [1, 2].map((n) => ({ kind: "engine" as const, id: `tab-${n}`, title: `t${n}`, ordinal: n })),
      activeId: "tab-1",
      nextOrdinal: 3,
    } as never,
    "a",
    [
      { key: "a::tab-1", alive: false, evicted: true, exit: null },
      { key: "a::tab-2", alive: false },
    ],
  )
  expect([farTabLabel(asleep, 0), farTabLabel(ended, 1)]).toEqual(["1 t1", "2 t2 ✕"])
})

test("with another computer's session selected, nothing is typed into the session shown before it", async () => {
  const far = { id: "far", origin: { machineId: "studio", hostLabel: "studio" } }
  setMachineHub({ tasksSignal: () => ({ get: () => [far] }) } as never)
  const typed: string[] = []
  const said: string[] = []
  let handles: UseEditorHandlesResult | undefined
  function Host() {
    handles = useEditorHandles({
      orchestrator: { getTask: () => undefined, reportUiEvent: () => {} } as never,
      worktree: "/far/wt",
      selectedId: "far",
      focus: useFocus(),
      notifyError: (message) => void said.push(message),
      activateTask: () => {},
    })
    return null
  }
  try {
    await renderComponent(<Host />, { providers: { focus: true, dialog: true } })
    const type = (text: string) => typed.push(text) > 0
    handles?.onEngineSendReady(type)
    handles?.onEnginePasteReady(type)
    handles?.onDiffTabReady((path) => void type(path))
    handles?.onEditorTabReady((command) => void type(command.join(" ")))
    await act(async () => {
      handles?.onMention("a.ts")
      handles?.onOpenDiff("a.ts")
      handles?.onOpenFile("a.ts")
      handles?.onCreatePR()
      handles?.onCreatePRFor("far")
      handles?.onFixChecks("far")
      handles?.onResolveConflicts("far")
      await Bun.sleep(20)
    })
    expect(typed).toEqual([])
    expect(said).toEqual(Array(7).fill(t("tasks.machine.onlyThere", { host: "studio" })))
  } finally {
    setMachineHub(null)
  }
})
