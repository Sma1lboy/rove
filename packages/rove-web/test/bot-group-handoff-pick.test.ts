import { expect, test } from "bun:test"
import { pinned, sessionLabels } from "../src/bots/bot-group-handoff-pick.ts"

test("the place chosen for a hand-off stays chosen when the list reorders, and is never swapped when it leaves", () => {
  expect(pinned(null, ["/a/shop", "/b/shop"])).toEqual({ gone: false })
  expect(pinned("/b/shop", ["/a/shop", "/b/shop"])).toEqual({ place: "/b/shop", gone: false })
  expect(pinned("/b/shop", ["/c/new", "/b/shop", "/a/shop"])).toEqual({ place: "/b/shop", gone: false })
  expect(pinned("/b/shop", ["/c/new", "/a/shop"])).toEqual({ gone: true })
})

test("sessions with one title are told apart by workspace and branch, then by the end of their id", () => {
  const labels = sessionLabels([
    { id: "01AAAA1111", title: "Fix login", branch: "fix/login", place: "a/shop" },
    { id: "01BBBB2222", title: "Fix login", branch: "fix/login", place: "b/shop" },
    { id: "01CCCC3333", title: "Docs", branch: "docs", place: "site" },
    { id: "01DDDD4444", title: "Notes", branch: "", place: "" },
    { id: "01EEEE5555", title: "Notes", branch: "", place: "" },
  ])
  expect([...labels.values()]).toEqual([
    "Fix login · a/shop · fix/login",
    "Fix login · b/shop · fix/login",
    "Docs",
    "Notes · …4444",
    "Notes · …5555",
  ])
})
