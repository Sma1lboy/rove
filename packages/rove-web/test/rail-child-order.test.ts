import { describe, expect, test } from "bun:test"
import type { TaskRow } from "rove-bridge/protocol"
import { railLatestRows, railStateRows } from "../src/rail/rail-states.ts"
import { type RailInput, type SortMode, railRows } from "../src/rail/rail.ts"

const row = (id: string, repo: string, created: number, since: number, extra: Partial<TaskRow> = {}): TaskRow =>
  ({
    id,
    title: id,
    label: id,
    branch: id,
    repo,
    kind: "task",
    rank: 1,
    createdAt: new Date(created).toISOString(),
    updatedAt: new Date(since).toISOString(),
    activity: { state: "idle", forMs: 0, since },
    ...extra,
  }) as TaskRow

const bot = row("bot", "/h/.rove/bots/x", 1, 1, { kind: "dir", connector: "bot" })
const kids = (aRepo: string, bRepo: string, a: number, b: number, parent: string): TaskRow[] => [
  row("kidA", aRepo, 10, a, { parentTaskId: parent }),
  row("kidB", bRepo, 20, b, { parentTaskId: parent }),
]
const input = (tasks: TaskRow[], sort: SortMode, extra: Partial<RailInput> = {}): RailInput => ({
  tasks,
  remote: [],
  machines: [],
  sort,
  query: "",
  ...extra,
})
const ids = (rows: ReturnType<typeof railRows>["rows"]) => rows.flatMap((r) => (r.kind === "task" ? [r.id] : []))

const cases: [string, TaskRow, (a: number, b: number) => TaskRow[]][] = [
  ["a bot's children in one other workspace", bot, (a, b) => kids("/r/app", "/r/app", a, b, "bot")],
  ["a bot's children in two workspaces", bot, (a, b) => kids("/r/app", "/r/two", a, b, "bot")],
  [
    "a workspace merged from two checkouts",
    row("p", "/r/app", 1, 1, { repoId: "same" }),
    (a, b) => kids("/r/app", "/r/clone", a, b, "p").map((kid) => ({ ...kid, repoId: "same" })),
  ],
]

describe("child sessions never move with activity", () => {
  for (const [name, parent, children] of cases) {
    for (const sort of ["activity", "attention", "recent", "name", "default"] as const) {
      test(`${name}, ${sort} sort`, () => {
        const order = (a: number, b: number) => ids(railRows(input([parent, ...children(a, b)], sort)).rows)
        expect(order(100, 50)).toEqual(order(50, 100))
        if (sort === "activity" || sort === "attention") expect(order(50, 100).slice(1)).toEqual(["kidA", "kidB"])
      })
    }
  }

  test("a workspace's own sort, while the rail moves workspaces by activity", () => {
    const views = { "project:~bots": { sort: "name" as const } }
    const order = (a: number, b: number) =>
      ids(railRows(input([bot, ...kids("/r/app", "/r/two", a, b, "bot")], "activity", { views })).rows)
    expect(order(100, 50)).toEqual(order(50, 100))
  })

  test("by state and as one latest list", () => {
    for (const build of [railStateRows, railLatestRows]) {
      for (const sort of ["activity", "attention"] as const) {
        const order = (a: number, b: number) =>
          ids(build(input([bot, ...kids("/r/app", "/r/two", a, b, "bot")], sort)).rows)
        expect(order(100, 50)).toEqual(["bot", "kidA", "kidB"])
        expect(order(50, 100)).toEqual(["bot", "kidA", "kidB"])
      }
    }
  })

  test("top-level rows still move with activity", () => {
    for (const sort of ["activity", "attention"] as const) {
      const order = (a: number, b: number) =>
        ids(railRows(input([row("a", "/r/app", 10, a), row("b", "/r/app", 20, b)], sort)).rows)
      expect(order(100, 50)).toEqual(["a", "b"])
      expect(order(50, 100)).toEqual(["b", "a"])
    }
  })

  test("a pinned child and a bot's own conversations stay ahead", () => {
    const tasks = [
      bot,
      ...kids("/r/app", "/r/app", 100, 50, "bot"),
      row("chat", "/h/.rove/bots/x", 30, 1, { kind: "dir", connector: "bot-chat", parentTaskId: "bot" }),
      row("pin", "/r/app", 40, 1, { pinned: true, parentTaskId: "bot" }),
    ]
    for (const sort of ["activity", "attention"] as const)
      expect(ids(railRows(input(tasks, sort)).rows)).toEqual(["bot", "pin", "chat", "kidA", "kidB"])
  })
})
