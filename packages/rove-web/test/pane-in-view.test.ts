import { afterEach, beforeEach, expect, test } from "bun:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type { SplitView, TabRow, TaskRow } from "rove-bridge/protocol"

let phone = false
const memory = new Map<string, string>()
const storage = {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => void memory.set(key, value),
  removeItem: (key: string) => void memory.delete(key),
}
Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: storage })
const was = { window: globalThis.window, CSS: globalThis.CSS }
beforeEach(() => {
  Object.assign(globalThis, {
    CSS: { supports: () => false },
    window: {
      setTimeout: () => 0,
      matchMedia: () => ({ matches: phone, addEventListener() {}, removeEventListener() {} }),
    },
  })
})
const opened = new Set<string>()
afterEach(() => {
  for (const id of opened) setBlocks(id, newBlocks())
  opened.clear()
  phone = false
  Object.assign(globalThis, was)
})

const { BridgeClient } = await import("../src/bridge.ts")
const { leafWith, newBlocks, place } = await import("../src/blocks/block-model.ts")
const { opensOnTerminal } = await import("../src/blocks/block-legacy.ts")
const { seedBlocks } = await import("../src/blocks/block-seed.ts")
const { blocksOf, setBlocks, tabShown } = await import("../src/blocks/block-state.ts")
const { AppModel } = await import("../src/model.ts")
const { narrowTo, narrowView } = await import("../src/panels/panel-layout.ts")
const { useRailKeys } = await import("../src/rail/rail-keys.ts")
const { openPane } = await import("../src/rail/rail-pane-row.tsx")
const { withPanes } = await import("../src/rail/rail-panes.ts")
const { groupByProject, navRows } = await import("../src/rail/rail.ts")
const { sessionRowMenu } = await import("../src/rail/rail-row-handlers.ts")
const { sessionTabMenu } = await import("../src/rail/row-actions.tsx")
const { backToTasks, enterWorkspace, narrowPane } = await import("../src/shell/layout.ts")
const { allCommands } = await import("../src/shell/commands.ts")
const { followSelection } = await import("../src/shell/selection/follow-selection.ts")
const { activeLeafOf, activeLeaves } = await import("../src/split/split-actions.tsx")
await import("../src/split/split-view.tsx")
const { streamKey } = await import("../src/terminal/term-contract.ts")
const { registerTerm } = await import("../src/terminal/term-control.ts")
const { page } = await import("../src/ui.ts")
const { showChat } = await import("../src/transcript/transcript-focus.ts")

const splitOf = (shells: number): SplitView => ({
  root: {
    kind: "group",
    orientation: "row",
    children: Array.from({ length: shells + 1 }, (_, i) => ({
      kind: "leaf" as const,
      id: `leaf-${i + 1}`,
      title: null,
      own: i === 0,
    })),
  },
  activeLeafId: "leaf-1",
})
const tabWith = (shells: number): TabRow =>
  ({
    id: "tab-1",
    kind: "engine",
    title: "claude",
    alive: true,
    ...(shells ? { split: splitOf(shells) } : {}),
  }) as unknown as TabRow
const session = (id: string, extra: Partial<TaskRow> = {}): TaskRow =>
  ({ id, title: id, label: id, repo: "/r/shop", kind: "dir", branch: id, rank: 1, ...extra }) as TaskRow
const BOT = session("bot", { connector: "bot", repo: "/bots/atlas" })
const TALK = session("talk", { connector: "bot-chat", repo: "/bots/atlas" })

function open(rows: TaskRow[], shells: number) {
  const client = new BridgeClient("ws://test", "test")
  const replies: ((value: unknown) => void)[] = []
  const splits: Record<string, unknown>[] = []
  client.request = ((op: string, args: Record<string, unknown>) =>
    new Promise((resolve) => {
      if (op !== "tab.split") return
      splits.push(args)
      replies.push(resolve)
    })) as never
  const model = new AppModel(client, { cacheBoot: false })
  Object.assign(model, { refreshTabsNow: async () => {} })
  model.onSelect = enterWorkspace
  model.tasks.set({ tasks: rows, archived: [], attention: [] } as never)
  model.tabs.set(Object.fromEntries(rows.map((row) => [row.id, [tabWith(shells)]])))
  activeLeaves.set({})
  for (const row of rows) {
    opened.add(row.id)
    setBlocks(row.id, newBlocks(["chat:tab-1"]))
  }
  followSelection(model)
  return { model, splits, replies }
}

const railOf = (model: InstanceType<typeof AppModel>, rows: TaskRow[]) =>
  withPanes(navRows(groupByProject(rows)), model.tabs.get())
const paneRow = (model: InstanceType<typeof AppModel>, rows: TaskRow[], id: string, leaf: string) => {
  const row = railOf(model, rows).find((one) => one.kind === "pane" && one.task.id === id && one.leaf === leaf)
  if (row?.kind !== "pane") throw new Error(`no row for ${leaf}`)
  return row
}
const paneInUse = (id: string) => activeLeafOf(id, tabWith(3), splitOf(3))
const run = (model: InstanceType<typeof AppModel>, id: string) => {
  const command = allCommands().find((one) => one.id === id)
  if (command?.live?.(model) !== false) command?.run(model)
}

const pressEnter = (model: InstanceType<typeof AppModel>, rows: TaskRow[], id: string, leaf: string) => {
  const row = paneRow(model, rows, id, leaf)
  let press: ((e: never) => void) | undefined
  const filters = { search: { active: false, query: "" }, setSearch: () => {} }
  renderToStaticMarkup(
    createElement(function Rail() {
      const keys = useRailKeys(model, railOf(model, rows), filters as never, {
        onNewTask: () => {},
        onSettings: () => {},
        selectedId: null,
      })
      if (keys.cursor !== row.id) keys.setCursor(row.id)
      press = keys.onKeyDown as never
      return null
    }),
  )
  const plain = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false }
  const target = { closest: () => null }
  press?.({ key: "Enter", code: "Enter", ...plain, target, preventDefault() {} } as never)
}

const WAYS = [
  [
    "a click on",
    (model: InstanceType<typeof AppModel>, rows: TaskRow[], id: string, leaf: string) =>
      openPane(model, paneRow(model, rows, id, leaf)),
  ],
  ["Enter on", pressEnter],
] as const

for (const [way, press] of WAYS) {
  test(`${way} a pane shows the terminal of the selected session, though only its chat was open`, () => {
    const rows = [session("a")]
    const { model } = open(rows, 3)
    model.select("a", "tab-1")
    expect(tabShown("a", "chat:tab-1")).toBe(true)
    press(model, rows, "a", "leaf-3")
    expect(tabShown("a", "term:tab-1")).toBe(true)
    expect(paneInUse("a")).toBe("leaf-3")
  })

  test(`${way} a pane shows the terminal in place of the chat on a phone`, () => {
    phone = true
    const rows = [session("a"), session("b")]
    const { model } = open(rows, 3)
    model.select("a", "tab-1")
    for (const id of ["a", "b"]) {
      narrowTo("a", "chat")
      press(model, rows, id, "leaf-2")
      expect(model.selection.get().taskId).toBe(id)
      expect(narrowView.get()).toBe("terminal")
      expect(paneInUse(id)).toBe("leaf-2")
    }
  })
}

test("a pane of another session brings that session's terminal out from behind its chat", () => {
  const rows = [session("a"), session("b")]
  const { model } = open(rows, 3)
  setBlocks("b", place(newBlocks(["chat:tab-1"]), "term:tab-1", "main", false))
  model.select("a", "tab-1")
  openPane(model, paneRow(model, rows, "b", "leaf-4"))
  expect(model.selection.get()).toEqual({ taskId: "b", tabId: "tab-1" })
  expect(tabShown("b", "term:tab-1")).toBe(true)
  expect(paneInUse("b")).toBe("leaf-4")
})

test("a session that would open on its chat opens on the terminal when its pane is picked first", () => {
  const rows = [session("a"), session("fresh")]
  const { model } = open(rows, 1)
  showChat("fresh")
  openPane(model, paneRow(model, rows, "fresh", "leaf-2"))
  const blocks = seedBlocks(
    [{ id: "chat:tab-1" }, { id: "term:tab-1", optional: true }],
    { columns: [], weights: {} } as never,
    { terminalFirst: opensOnTerminal("fresh"), picked: "tab-1" },
  )
  expect(leafWith(blocks, "chat:tab-1")?.active).toBe("term:tab-1")
})

test("a pane gets the keyboard once its terminal is in front", () => {
  const rows = [session("a")]
  const { model } = open(rows, 1)
  model.select("a", "tab-1")
  const seen: boolean[] = []
  const off = registerTerm({
    stream: streamKey("a", "tab-1", "leaf-2"),
    focus: () => void seen.push(tabShown("a", "term:tab-1")),
  } as never)
  openPane(model, paneRow(model, rows, "a", "leaf-2"))
  off()
  expect(seen).toEqual([true])
})

test("a bot has no terminal to show, so its panes have no rows and nothing offers to split it", () => {
  for (const row of [BOT, TALK]) {
    const { model, splits } = open([row], 3)
    model.select(row.id, "tab-1")
    expect(railOf(model, [row]).filter((one) => one.kind === "pane")).toEqual([])
    const offered = [
      ...sessionTabMenu(model, row, tabWith(3), false),
      ...sessionRowMenu(model, row, undefined, () => {}, false),
    ].flatMap((item) => [item.label, ...(item.children ?? []).map((child) => child.label)])
    expect(offered.filter((label) => /split|pane/i.test(String(label)))).toEqual([])
    for (const way of ["right", "down"]) {
      expect(
        allCommands()
          .find((one) => one.id === `workspace.split.${way}`)
          ?.live?.(model),
      ).toBe(false)
      run(model, `workspace.split.${way}`)
    }
    expect(splits).toEqual([])
    expect(tabShown(row.id, "chat:tab-1")).toBe(true)
  }
})

test("splitting the selected session from the sidebar leaves the page that covers it", () => {
  const row = session("a")
  const { model, splits } = open([row], 0)
  model.select("a", "tab-1")
  page.set("inbox")
  SPLITS["the sidebar's menu"](model, row)
  expect(splits).toHaveLength(1)
  expect(page.get()).toBeNull()
})

const SPLITS = {
  "the shortcut": (model: InstanceType<typeof AppModel>) => run(model, "workspace.split.right"),
  "the tab's menu": (model: InstanceType<typeof AppModel>, row: TaskRow) =>
    pick(sessionTabMenu(model, row, tabWith(0), phone)),
  "the sidebar's menu": (model: InstanceType<typeof AppModel>, row: TaskRow) =>
    pick(sessionRowMenu(model, row, undefined, () => {}, phone)),
}
const pick = (items: ReturnType<typeof sessionTabMenu>) =>
  items
    .flatMap((item) => [item, ...(item.children ?? [])])
    .find((item) => item.label === "Split terminal right")
    ?.run?.()

for (const [way, split] of Object.entries(SPLITS)) {
  test(`splitting three times fast with ${way} in the chat shows every new shell`, async () => {
    const row = session("a")
    const { model, splits, replies } = open([row], 0)
    model.select("a", "tab-1")
    for (let i = 0; i < 3; i++) {
      split(model, row)
      expect(tabShown("a", "term:tab-1")).toBe(true)
    }
    expect(splits).toHaveLength(3)
    for (const [i, reply] of replies.entries()) {
      reply({ leaf: `leaf-${i + 2}`, changed: true, split: splitOf(i + 1) })
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    expect(tabShown("a", "term:tab-1")).toBe(true)
    expect(blocksOf("a").front).toBe("term:tab-1")
    expect(paneInUse("a")).toBe("leaf-4")
  })

  test(`splitting with ${way} on a phone leaves the chat for the terminal`, () => {
    phone = true
    const row = session("a")
    const { model, splits } = open([row], 0)
    model.select("a", "tab-1")
    narrowTo("a", "chat")
    backToTasks()
    split(model, row)
    expect(splits).toHaveLength(1)
    expect(narrowPane.get()).toBe("workspace")
    expect(narrowView.get()).toBe("terminal")
  })
}
