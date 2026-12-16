import { beforeEach, describe, expect, test } from "bun:test"
import type { MouseEvent } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../src/i18n/index.ts"
import type { AppModel } from "../src/model.ts"
import { pickClick, pickRowMenu, railPick } from "../src/rail/rail-pick.tsx"
import type { NavRow } from "../src/rail/rail.ts"

const head = (id: string) => ({ kind: "project", id }) as NavRow
const task = (id: string, extra: Partial<TaskRow> = {}) =>
  ({ kind: "task", id, task: { id, repo: "/r/app", ...extra } }) as NavRow
const rows = [head("p1"), task("a"), task("b"), head("p2"), task("c"), task("d")]
const click = (mods: Partial<MouseEvent> = {}) =>
  ({ shiftKey: false, metaKey: false, ctrlKey: false, ...mods }) as MouseEvent
const picked = () => [...railPick.get().ids].sort()
const model = {} as AppModel

beforeEach(() => railPick.set({ ids: new Set(), anchor: null }))

describe("rail multi-pick", () => {
  test("Shift+click picks the task rows from the last plain click to here, across project headers", () => {
    expect(pickClick(click(), "b", rows, null)).toBe(false)
    expect(pickClick(click({ shiftKey: true }), "d", rows, null)).toBe(true)
    expect(picked()).toEqual(["b", "c", "d"])
    pickClick(click({ shiftKey: true }), "a", rows, null)
    expect(picked()).toEqual(["a", "b"])
  })

  test("Cmd/Ctrl+click adds the open task first, then toggles rows; a plain click clears", () => {
    pickClick(click({ metaKey: true }), "c", rows, "a")
    expect(picked()).toEqual(["a", "c"])
    pickClick(click({ ctrlKey: true }), "a", rows, "a")
    expect(picked()).toEqual(["c"])
    pickClick(click(), "d", rows, "a")
    expect(picked()).toEqual([])
  })

  test("only top-level sessions of one local workspace can be grouped; child sessions cannot", () => {
    const top = [head("p1"), task("a"), task("b")]
    railPick.set({ ids: new Set(["a", "b"]), anchor: "a" })
    expect(pickRowMenu(model, "a", top)?.map((item) => item.label)).toContain(t("menu.groupMany", { count: 2 }))

    const kids = [head("p1"), task("p"), task("c1", { parentTaskId: "p" }), task("c2", { parentTaskId: "p" })]
    railPick.set({ ids: new Set(["c1", "c2"]), anchor: "c1" })
    expect(pickRowMenu(model, "c1", kids)?.map((item) => item.label)).not.toContain(t("menu.groupMany", { count: 2 }))

    railPick.set({ ids: new Set(["p", "c1"]), anchor: "p" })
    expect(pickRowMenu(model, "p", kids)?.map((item) => item.label)).not.toContain(t("menu.groupMany", { count: 2 }))

    const legacyGroupedKids = [
      head("p1"),
      task("p"),
      task("c1", { parentTaskId: "p", groupId: "g1", groupTitle: "Old" }),
      task("c2", { parentTaskId: "p", groupId: "g1", groupTitle: "Old" }),
    ]
    railPick.set({ ids: new Set(["c1", "c2"]), anchor: "c1" })
    const labels = pickRowMenu(model, "c1", legacyGroupedKids)?.map((item) => item.label)
    expect(labels).not.toContain(t("menu.groupMany", { count: 2 }))
    expect(labels).toContain(t("menu.ungroup"))
  })
})
