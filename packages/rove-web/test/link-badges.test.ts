import { expect, test } from "bun:test"
import { badgeLift, claimLabel, expandLinks, token } from "../src/review/link-badges.tsx"

test("a send swaps each badge, CJK and emoji titles included, back for its URL", () => {
  const links = {
    '虫子 on X: "我的🌟': { url: "https://x.com/a" },
    "github.com/a/b": { url: "https://github.com/a/b" },
  }
  const text = `看${token('虫子 on X: "我的🌟')}和${token("github.com/a/b")}结尾`
  expect(expandLinks(text, links)).toBe("看https://x.com/a和https://github.com/a/b结尾")
})

test("two URLs that cut to the same label each send their own URL, even from different drafts", () => {
  const label = "…/very/long/path/to/page"
  const first = claimLabel({}, label, "https://a.dev/very/long/path/to/page")
  const links = { [first]: { url: "https://a.dev/very/long/path/to/page" } }
  const second = claimLabel(links, label, "https://b.dev/very/long/path/to/page")
  expect(second).not.toBe(first)
  const all = { ...links, [second]: { url: "https://b.dev/very/long/path/to/page" } }
  expect(expandLinks(token(first), all)).toBe("https://a.dev/very/long/path/to/page")
  expect(expandLinks(token(second), all)).toBe("https://b.dev/very/long/path/to/page")
  expect(claimLabel(all, label, "https://a.dev/very/long/path/to/page")).toBe(first)
})

test("a badge name with no tall letter is lifted to sit centred in its pill, more when it has a tail; other names stay on the line", () => {
  expect(badgeLift("Alfred")).toBe(0)
  expect(badgeLift("嘻嘻")).toBe(0)
  expect(badgeLift("a1.dev/x")).toBe(0)
  expect(badgeLift("rove")).toBeGreaterThan(0)
  expect(badgeLift("everyone")).toBeGreaterThan(badgeLift("rove"))
  expect(badgeLift("Poppy")).toBeLessThan(badgeLift("rove"))
})
