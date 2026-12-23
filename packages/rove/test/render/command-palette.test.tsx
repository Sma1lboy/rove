/** @jsxImportSource @opentui/react */
import { expect, it, mock } from "bun:test"
import { bindByIds } from "@sma1lboy/rove-client/keys/keybindings.ts"
import { prefixAction } from "@sma1lboy/rove-client/keys/keymap-dispatch.ts"
import type { searchOtherMachines } from "@sma1lboy/rove-core/engine/history/search/other-machines.ts"
import { CommandPalette } from "../../src/tui-react/component/command-palette"
import { DoctorSuggestions } from "../../src/tui-react/component/doctor-suggestions"
import { HelpDialog } from "../../src/tui-react/component/help-dialog"
import { useBindings } from "../../src/tui-react/lib/keymap"
import { useDialog } from "../../src/tui-react/ui/dialog"
import { act, renderComponent, settle } from "./harness"

const searched: string[] = []
const real = { ...(await import("@sma1lboy/rove-core/engine/history/session-search.ts")) }
mock.module("@sma1lboy/rove-core/engine/history/session-search.ts", () => ({
  ...real,
  searchTasks: async (...args: Parameters<typeof real.searchTasks>) => {
    const query = args[1]
    if (query !== "restart") return real.searchTasks(...args)
    searched.push(query)
    return {
      query,
      matches: [
        {
          taskId: "T1",
          title: "Audit the daemon",
          tabId: "tab-2",
          role: "user",
          at: new Date().toISOString(),
          snippet: "Create NOTES.md with one line 'restart path audit'",
        },
      ],
      skipped: [],
      truncated: false,
    }
  },
}))

it("filters real help rows by action name and shows an empty result", async () => {
  const r = await renderComponent(<HelpDialog currentScope="sidebar" />, { providers: { dialog: true } })
  await act(async () => {
    r.mockInput.pressKey("/")
    await settle()
  })
  await act(async () => {
    r.mockInput.typeText("worktree")
    await settle()
  })
  expect(await r.frame()).toContain("Open worktrees")
  expect(await r.frame()).not.toContain("Open settings")
  await act(async () => {
    r.mockInput.typeText("zzzz")
    await settle()
  })
  expect(await r.frame()).toContain("No matching actions")
  r.destroy()
})

it("opens via prefix, learns the chord and executes after the modal closes", async () => {
  let calls = 0
  function Driver() {
    const dialog = useDialog()
    useBindings(() => ({
      enabled: dialog.stack.length === 0,
      bindings: bindByIds({
        "palette.open": prefixAction(() => CommandPalette.show(dialog)),
        "settings.open": prefixAction(() => calls++),
      }),
    }))
    return <text>Workspace</text>
  }
  const r = await renderComponent(<Driver />, { providers: { dialog: true } })
  await act(async () => {
    r.mockInput.pressKey("a", { ctrl: true })
    r.mockInput.pressKey("/")
    await settle()
  })
  expect(await r.frame()).toContain("Search commands")
  await act(async () => {
    r.mockInput.typeText("sttng")
    await settle()
  })
  const frame = await r.frame()
  expect(frame).toContain("Open settings")
  expect(frame).toContain(",")
  await act(async () => {
    r.mockInput.pressEnter()
    await settle()
  })
  expect(calls).toBe(1)
  expect(await r.frame()).not.toContain("Search commands")
  r.destroy()
})

it("lists a chordless extra command and runs it on enter", async () => {
  let ran = 0
  function Driver() {
    const dialog = useDialog()
    useBindings(() => ({
      enabled: dialog.stack.length === 0,
      bindings: bindByIds({
        "palette.open": prefixAction(() =>
          CommandPalette.show(dialog, undefined, [
            { id: "feedback.report", name: "Report a problem", run: () => ran++ },
          ]),
        ),
      }),
    }))
    return <text>Workspace</text>
  }
  const r = await renderComponent(<Driver />, { providers: { dialog: true } })
  await act(async () => {
    r.mockInput.pressKey("a", { ctrl: true })
    r.mockInput.pressKey("/")
    await settle()
  })
  await act(async () => {
    r.mockInput.typeText("report")
    await settle()
  })
  expect(await r.frame()).toContain("Report a problem")
  await act(async () => {
    r.mockInput.pressEnter()
    await settle()
  })
  expect(ran).toBe(1)
  r.destroy()
})

it("prints both doctor fix kinds without offering an execution control", async () => {
  const r = await renderComponent(
    <DoctorSuggestions
      fixes={[
        {
          kind: "run",
          id: "restart",
          label: "Daemon unavailable",
          command: ["rove", "daemon", "restart"],
          why: "Keeps sessions",
        },
        {
          kind: "manual",
          id: "login",
          label: "Login required",
          action: "Sign in from your engine CLI",
          why: "Only you can authorize",
        },
      ]}
    />,
  )
  const frame = await r.frame()
  expect(frame).toContain("rove daemon restart")
  expect(frame).toContain("Sign in from your engine CLI")
  expect(frame).toContain("Only you can authorize")
  await act(async () => {
    r.mockInput.pressEnter()
    await settle()
  })
  expect(await r.frame()).toBe(frame)
  r.destroy()
})

it("lists tasks by title and conversation hits, and Enter opens the picked one even after another machine's hits land above it", async () => {
  const opened: Array<[string, string | undefined]> = []
  const deck = Promise.withResolvers<Awaited<ReturnType<typeof searchOtherMachines>>>()
  const search = {
    orchestrator: { listTasks: () => [], rpc: { request: async () => ({ turns: [] }) } } as never,
    tasks: [{ id: "T2", title: "Restart the bridge", kind: "task" }] as never,
    openTask: (taskId: string, tabId?: string) => opened.push([taskId, tabId]),
    debounceMs: 0,
    elsewhere: () => deck.promise,
  }
  function Driver() {
    const dialog = useDialog()
    useBindings(() => ({
      enabled: dialog.stack.length === 0,
      bindings: bindByIds({ "palette.open": prefixAction(() => CommandPalette.show(dialog, search)) }),
    }))
    return <text>Workspace</text>
  }
  const r = await renderComponent(<Driver />, { providers: { dialog: true } })
  await act(async () => {
    r.mockInput.pressKey("a", { ctrl: true })
    r.mockInput.pressKey("/")
    await settle()
  })
  await act(async () => {
    r.mockInput.typeText("restart")
    await settle()
  })
  await act(async () => settle())
  expect(searched.at(-1)).toBe("restart")
  const frame = await r.frame()
  expect(frame).toContain("Sessions")
  expect(frame).toContain("Restart the bridge")
  expect(frame).toContain("In conversations")
  expect(frame).toContain("Audit the daemon")
  expect(frame).toContain("restart path audit")
  await act(async () => {
    r.mockInput.pressArrow("down")
    r.mockInput.pressArrow("down")
    await settle()
  })
  await act(async () => {
    deck.resolve({
      matches: [
        {
          taskId: "FAR",
          title: "Relay on the deck",
          machine: "deck",
          role: "assistant",
          at: new Date(Date.now() + 60_000).toISOString(),
          snippet: "restart it there",
        },
      ],
      skipped: [],
      truncated: false,
      notSearched: [{ machine: "mini", reason: "too-old" }],
    })
    await settle()
  })
  const both = await r.frame()
  expect(both.indexOf("Relay on the deck")).toBeLessThan(both.indexOf("Audit the daemon"))
  expect(both).toContain("deck · agent")
  expect(both).toContain("Not searched: mini (its Rove is too old).")
  await act(async () => {
    r.mockInput.pressEnter()
    await settle()
  })
  expect(opened).toEqual([["T1", "tab-2"]])
  expect(await r.frame()).not.toContain("Search commands")
  r.destroy()
})

it("keeps the picked command whole on screen while moving through the list in a 60×20 window", async () => {
  const names = Array.from({ length: 14 }, (_, i) => `Command ${i} with a name long enough to wrap in a narrow window`)
  function Open() {
    const dialog = useDialog()
    useBindings(() => ({
      enabled: dialog.stack.length === 0,
      bindings: [
        {
          key: "o",
          cmd: () =>
            CommandPalette.show(
              dialog,
              undefined,
              names.map((name, i) => ({ id: `n${i}`, name, run: () => {} })),
            ),
        },
      ],
    }))
    return null
  }
  const r = await renderComponent(<Open />, { width: 60, height: 20, providers: { dialog: true } })
  await act(async () => {
    r.mockInput.pressKey("o")
    await settle()
  })
  for (const [i] of names.entries()) {
    const lines = (await r.frame()).split("\n")
    expect(lines.filter((line) => /› Command \d+ with a name ?\.{3}.* window/.test(line)).join()).toContain(
      `› Command ${i} `,
    )
    await act(async () => {
      r.mockInput.pressArrow("down")
      await settle()
    })
  }
})
