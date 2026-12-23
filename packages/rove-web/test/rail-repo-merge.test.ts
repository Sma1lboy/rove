import { describe, expect, test } from "bun:test"
import type { TaskRow } from "rove-bridge/protocol"
import { projectNamer } from "../src/rail/project-namer.ts"
import { rowRepo } from "../src/rail/rail-states.ts"
import { projectName, railRows } from "../src/rail/rail.ts"
import { sessionRepos } from "../src/sessions/sessions-data.ts"

const task = (id: string, repo: string, extra: Partial<TaskRow> = {}): TaskRow =>
  ({ id, title: id, label: id, repo, kind: "task", branch: id, rank: 1, ...extra }) as TaskRow
const on =
  (machine: string) =>
  (id: string, repo: string, extra: Partial<TaskRow> = {}) =>
    task(id, repo, { machine: { id: machine, label: machine }, ...extra })
const onNarwhal = on("narwhal")
const onMac = on("mac")

const base = {
  sort: "default" as const,
  query: "",
}
const machines = [
  { alias: "narwhal", hostLabel: "narwhal" },
  { alias: "mac", hostLabel: "mac" },
]
const rove = { repoId: "github.com/me/rove" }
const heads = (rows: ReturnType<typeof railRows>["rows"]) => rows.filter((row) => row.kind === "project")

describe("one project per repo across machines", () => {
  test("a bot whose home folder shares the repo's directory name leaves the local directory name on the header", () => {
    const { rows } = railRows({
      ...base,
      tasks: [
        task("bot", "/home/.rove/bots/rove", { kind: "dir", connector: "bot" }),
        task("mine", "/w/rove", { repoId: "github.com/sma1lboy/rove" }),
      ],
      remote: [],
      machines,
    })
    expect(heads(rows).find((row) => row.repo === "/w/rove")?.label).toBe("rove")
  })

  test("a bot called like a repo is named by its kind wherever a session's project is shown, and is no project", () => {
    const bot = task("Rove", "/home/.rove/bots/rove", { kind: "dir", connector: "bot" })
    const mine = task("mine", "/w/rove")
    expect([rowRepo(bot, projectName), projectName(bot)]).toEqual([undefined, "Bots"])
    expect([rowRepo(mine, projectName), projectName(mine)]).toEqual(["rove", "rove"])
    expect(sessionRepos({ tasks: [bot, mine], archived: [] } as never)).toEqual(["/w/rove"])
  })

  test("a lone session row tells three same-named repos apart, and one repo's own sessions and copies do not clash", () => {
    const one = task("one", "/work/app", { repoId: "root:aaa" })
    const two = task("two", "/play/app", { repoId: "root:bbb" })
    const hosted = task("hosted", "/srv/app", { repoId: "github.com/acme/app" })
    const all = [one, task("again", "/work/app", { repoId: "root:aaa" }), two, hosted]
    expect([one, two, hosted].map(projectNamer(all))).toEqual(["work/app", "play/app", "acme/app"])
    const copies = [task("mine", "/w/rove", rove), onNarwhal("far", "/srv/code/rove", rove)]
    expect(copies.map(projectNamer(copies))).toEqual(["rove", "rove"])
  })

  test("the same repo here and on another machine is ONE header; each row keeps its own machine", () => {
    const { rows, groups } = railRows({
      ...base,
      tasks: [task("checkout", "/w/rove", { ...rove, kind: "dir" }), task("mine", "/w/rove", rove)],
      remote: [onNarwhal("far", "/srv/code/rove", rove)],
      machines,
    })
    expect(rows.map((row) => [row.id, row.kind, row.machine])).toEqual([
      ["project:github.com/me/rove", "project", undefined],
      ["checkout", "task", undefined],
      ["mine", "task", undefined],
      ["far", "task", "narwhal"],
    ])
    expect(heads(rows)).toEqual([{ id: "project:github.com/me/rove", kind: "project", repo: "/w/rove", label: "rove" }])
    expect(groups.map((group) => [group.repo, group.label])).toEqual([["/w/rove", "rove"]])
  })

  test("a repo only on other machines heads with the first machine's checkout and routes there", () => {
    const { rows } = railRows({
      ...base,
      tasks: [],
      remote: [onMac("b", "/home/rove", rove), onNarwhal("a", "/srv/rove", rove)],
      machines,
    })
    expect(heads(rows)).toEqual([
      {
        id: "project:github.com/me/rove",
        kind: "project",
        repo: "/srv/rove",
        label: "rove",
        machine: "narwhal",
      },
    ])
    expect(rows.slice(1).map((row) => [row.id, row.machine])).toEqual([
      ["a", "narwhal"],
      ["b", "mac"],
    ])
  })

  test("two different repos with one basename are two headers, told apart by owner/name", () => {
    const { rows } = railRows({
      ...base,
      tasks: [task("mine", "/w/rove", rove)],
      remote: [onNarwhal("fork", "/srv/rove", { repoId: "github.com/other/rove" })],
      machines,
    })
    expect(heads(rows).map((row) => [row.id, row.kind === "project" && row.label])).toEqual([
      ["project:github.com/me/rove", "me/rove"],
      ["project:github.com/other/rove", "other/rove"],
    ])
  })

  test("rows without a repo id keep one header per machine and path, neither naming a machine", () => {
    const { rows } = railRows({
      ...base,
      tasks: [task("mine", "/w/app")],
      remote: [onNarwhal("far", "/w/app")],
      machines,
    })
    expect(heads(rows).map((row) => [row.id, row.kind === "project" && row.label, row.machine])).toEqual([
      ["project:/w/app", "app", undefined],
      ["project:narwhal\0/w/app", "app", "narwhal"],
    ])
  })

  test("name sort orders merged projects by label; recent by their newest task on any machine", () => {
    const input = {
      ...base,
      tasks: [task("z", "/w/zeta", { repoId: "github.com/me/zeta", updatedAt: "2026-01-01" })],
      remote: [
        onNarwhal("a", "/srv/alpha", { repoId: "github.com/me/alpha", updatedAt: "2026-02-01" }),
        onNarwhal("z2", "/srv/zeta", { repoId: "github.com/me/zeta", updatedAt: "2026-03-01" }),
      ],
      machines,
    }
    expect(railRows({ ...input, sort: "name" }).rows.map((row) => row.id)).toEqual([
      "project:github.com/me/alpha",
      "a",
      "project:github.com/me/zeta",
      "z",
      "z2",
    ])
    expect(railRows({ ...input, sort: "recent" }).rows.map((row) => row.id)).toEqual([
      "project:github.com/me/zeta",
      "z2",
      "z",
      "project:github.com/me/alpha",
      "a",
    ])
  })
})

test("a Windows machine's project is headed by its folder name", async () => {
  const { projectLabel } = await import("@sma1lboy/rove-core/lib/pure/repo-label.ts")
  expect(projectLabel("C:\\Users\\me\\Downloads\\FactoryWeb", [])).toBe("FactoryWeb")
})

test("Latest activity puts the session with the newest status change, and its project, first", () => {
  const old = { createdAt: "2026-01-01T00:00:00Z" }
  const fresh = { createdAt: "2026-03-01T00:00:00Z" }
  const touched = { ...old, activity: { since: Date.parse("2026-04-01T00:00:00Z") } } as Partial<TaskRow>
  const tasks = [task("b-new", "/w/b", fresh), task("a-new", "/w/a", fresh), task("a-old", "/w/a", touched)]
  expect(railRows({ ...base, sort: "activity", tasks, remote: [], machines }).rows.map((row) => row.id)).toEqual([
    "project:/w/a",
    "a-old",
    "a-new",
    "project:/w/b",
    "b-new",
  ])
})
