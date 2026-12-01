import { describe, expect, it } from "vitest"
import { orphanTabsByTask } from "../../src/tui-react/panes/sidebar/orphan-tabs"

const session = (key: string, over: { alive?: boolean; title?: string | null } = {}) => ({ key, ...over })

describe("orphanTabsByTask", () => {
  it("derives a tab row for a live session whose task has no snapshot", () => {
    const map = orphanTabsByTask([session("t1::tab-1")], new Set())
    expect(map.get("t1")).toEqual([{ id: "tab-1", label: "⚠ tab-1", active: true, engine: true }])
  })

  it("prefers the live process title when the host observed one", () => {
    const map = orphanTabsByTask([session("t1::tab-1", { title: "  claude — building  " })], new Set())
    expect(map.get("t1")?.[0]?.label).toBe("⚠ claude — building")
  })

  it("surfaces a live session missing from its task's snapshot — the invisible engine", () => {
    const map = orphanTabsByTask([session("t1::tab-1"), session("t1::tab-2")], new Set(["t1::tab-2"]))
    expect(map.get("t1")?.map((t) => t.id)).toEqual(["tab-1"])
  })

  it("skips a tab the snapshot already answered for", () => {
    const map = orphanTabsByTask([session("t1::tab-1")], new Set(["t1::tab-1"]))
    expect(map.has("t1")).toBe(false)
  })

  it("ignores dead sessions and keys with no tab part", () => {
    const map = orphanTabsByTask([session("t1::tab-1", { alive: false }), session("bare-task-id")], new Set())
    expect(map.size).toBe(0)
  })

  it("collapses a split's shell leaf into its tab instead of minting a bogus row", () => {
    expect(orphanTabsByTask([session("t1::tab-2::leaf-1")], new Set(["t1::tab-2"])).size).toBe(0)
    const map = orphanTabsByTask([session("t1::tab-2"), session("t1::tab-2::leaf-1")], new Set())
    expect(map.get("t1")?.map((t) => t.id)).toEqual(["tab-2"])
  })

  it("keeps the first live leaf title and input order without modifying registered membership", () => {
    const registered = new Set(["t1::tab-2"])
    const map = orphanTabsByTask(
      [
        session("t1::tab-1", { alive: false, title: "dead" }),
        session("t1::tab-1::leaf-2", { title: "first live" }),
        session("t1::tab-1", { title: "later live" }),
        session("t1::tab-2::leaf-2"),
        session("t2::tab-1"),
        session("t1::tab-3"),
      ],
      registered,
    )
    expect([...registered]).toEqual(["t1::tab-2"])
    expect([...map.keys()]).toEqual(["t1", "t2"])
    expect(map.get("t1")).toEqual([
      { id: "tab-1", label: "⚠ first live", active: true, engine: true },
      { id: "tab-3", label: "⚠ tab-3", active: false, engine: true },
    ])
  })
})
