import { afterAll, expect, test } from "bun:test"
import type { AppModel } from "../src/model.ts"
import { narrowPane } from "../src/shell/layout.ts"
import { type NavPlace, backLabel, emptyNav, narrowBack, navState, trackNav } from "../src/shell/nav-history.ts"
import { createStore } from "../src/store.ts"
import { page } from "../src/ui.ts"

const model = {
  selection: createStore({ taskId: "t1", tabId: null }),
  tasks: createStore({ tasks: [{ id: "t1" }] }),
  select: () => {},
} as unknown as AppModel
const stop = trackNav(model)
afterAll(() => {
  stop()
  page.set(null)
  narrowPane.set("sidebar")
  navState.set(emptyNav)
})

const at = (...entries: NavPlace[]) => {
  navState.set({ entries, at: entries.length - 1 })
  narrowPane.set("workspace")
}
const task: NavPlace = { kind: "task", taskId: "t1", tabId: null }

test("back from a place opened on the Inbox or More page returns to that page", () => {
  at({ kind: "page", id: "inbox" }, task)
  narrowBack()
  expect(page.get()).toBe("inbox")
  at({ kind: "page", id: "more" }, { kind: "page", id: "routines" })
  narrowBack()
  expect(page.get()).toBe("more")
  expect(narrowPane.get()).toBe("workspace")
})

test("back from a tab page, or from a place not opened on Inbox or More, goes to the list", () => {
  at({ kind: "page", id: "more" }, { kind: "page", id: "inbox" })
  narrowBack()
  expect(narrowPane.get()).toBe("sidebar")
  at({ kind: "page", id: "bots" }, task)
  narrowBack()
  expect(narrowPane.get()).toBe("sidebar")
})

test("the back button is named for where it goes", () => {
  at({ kind: "page", id: "inbox" }, task)
  expect(backLabel()).toBe("Inbox")
  at({ kind: "page", id: "more" }, { kind: "page", id: "routines" })
  expect(backLabel()).toBe("More")
  at({ kind: "page", id: "bots" }, task)
  expect(backLabel()).toBe("Sessions")
})
