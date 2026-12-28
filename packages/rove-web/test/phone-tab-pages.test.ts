import { afterAll, expect, test } from "bun:test"
import type { AppModel } from "../src/model.ts"
import { narrowView, openedByPage } from "../src/panels/panel-layout.ts"
import { narrowPane, openSessions } from "../src/shell/layout.ts"
import {
  type NavPlace,
  backLabel,
  backsToList,
  emptyNav,
  narrowBack,
  navState,
  trackNav,
} from "../src/shell/nav-history.ts"
import { createStore } from "../src/store.ts"
import { page, sessionsQuery } from "../src/ui.ts"

const model = {
  selection: createStore({ taskId: "t1", tabId: null }),
  tasks: createStore({
    tasks: [{ id: "t1" }, { id: "gone", archived: true }, { id: "b1", label: "Scout", connector: "bot" }],
  }),
  preparing: createStore(null),
  select: () => {},
  hasLiveTasks: () => true,
} as unknown as AppModel
const stop = trackNav(model)
narrowView.set("terminal")
afterAll(() => {
  stop()
  narrowView.set("terminal")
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

test("back from a session found on the Sessions page returns to the search, still typed", () => {
  openSessions("", "active", true)
  expect(sessionsQuery.get()).toBe("")
  sessionsQuery.set("dropping jobs")
  at({ kind: "page", id: "sessions" }, task)
  page.set(null)
  expect(backLabel()).toBe("Sessions")
  narrowBack()
  expect(page.get()).toBe("sessions")
  expect(narrowPane.get()).toBe("workspace")
  expect(sessionsQuery.get()).toBe("dropping jobs")
  openSessions("", "archived")
  expect(sessionsQuery.get()).toBe("")
  page.set(null)
})

test("back from a tab page, or from a place not opened on Inbox, More or Sessions, goes to the list", () => {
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

test("back from a bot's Files view returns to its chat, and from the chat to the list", () => {
  at({ kind: "task", taskId: "b1", tabId: null })
  model.selection.set({ taskId: "b1", tabId: null })
  narrowView.set("files")
  page.set(null)
  expect(backLabel()).toBe("Scout")
  narrowBack()
  expect(narrowView.get()).toBe("terminal")
  expect(narrowPane.get()).toBe("workspace")
  narrowBack()
  expect(narrowPane.get()).toBe("sidebar")
})

test("a Diff the Inbox opened goes straight back to it; one opened later goes to the session first", () => {
  model.selection.set({ taskId: "t1", tabId: null })
  narrowView.set("terminal")
  narrowView.set("diff")
  at({ kind: "page", id: "inbox" }, task)
  openedByPage()
  page.set(null)
  narrowBack()
  expect(page.get()).toBe("inbox")
  page.set(null)
  at({ kind: "page", id: "inbox" }, task)
  narrowView.set("terminal")
  narrowView.set("diff")
  narrowBack()
  expect(page.get()).toBeNull()
  expect(narrowView.get()).toBe("terminal")
})

test("an archived session that was left on a file goes back to the list at once", () => {
  model.selection.set({ taskId: "gone", tabId: null })
  at({ kind: "task", taskId: "gone", tabId: null })
  narrowView.set("browser")
  expect(backsToList()).toBe(true)
})
