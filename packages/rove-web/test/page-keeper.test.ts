import { expect, test } from "bun:test"
import { type Leaving, keepPage } from "../src/browser/preview/page-keeper.ts"

const TAB = "http://192.168.1.20:8080/start"

function kept() {
  const left: [string, Leaving][] = []
  const moved: string[] = []
  const keeper = keepPage(
    TAB,
    "T::t1::",
    (_from, url) => void moved.push(url),
    (from, leaving) => void left.push([from, leaving]),
  )
  return { left, moved, hear: (said: object) => keeper.hear(said, true, () => {}) }
}

test("a redirect takes the place of the address that was asked for, and is a new step from any other page", () => {
  for (const [at, how] of [
    ["/start", "replace"],
    ["/go", "push"],
  ]) {
    const { left, moved, hear } = kept()
    hear({ leaves: "http://nas.local/in", how: "replace", at })
    hear({ at: "/go", how: "navigate" })
    expect(left).toEqual([[TAB, { url: "http://nas.local/in", how: how as "push", stays: false, tab: false }]])
    expect(moved).toEqual([])
  }
})

test("a page that stays is still heard, and only web addresses count", () => {
  const { left, moved, hear } = kept()
  for (const leaves of ["javascript:alert(1)", "file:///etc/passwd", "nonsense", `http://a.local/${"x".repeat(9000)}`])
    hear({ leaves, how: "push", stays: true, at: "/start" })
  expect(left).toEqual([])
  hear({ leaves: "https://example.com/", how: "push", stays: true, at: "/start" })
  expect(left).toHaveLength(1)
  hear({ moved: "/next", how: "push" })
  expect(moved).toEqual(["http://192.168.1.20:8080/next"])
})
