import { expect, test } from "bun:test"
import { regexSteps, stepsOf } from "./regex-steps.ts"

test.each([
  [/(a|ab)(c|bcd)(d*)/, "abcd"],
  [/(?<=\$)\d+(\.\d*)?/, "cost $12.50"],
  [/(["'])(?:\\.|(?!\1)[^\\])*\1/, `say "it's \\" ok" x`],
  [/^\s*(\w+)\s*$/m, "--\n  abc  \n--"],
  [/\bfoo\b/i, "food a FOO b"],
  [/(?<!a)b{2,3}?/, "abbbbb"],
  [/(?:(a)|b)*c/, "xaabac"],
  [/(?<q>x)\k<q>/, "axx"],
  [/\u{1F600}./u, "z😀q"],
  [/(.*?),(.*)/s, "a\nb,c"],
  [/nothing/, "to see"],
] as const)("%s finds what the engine finds", (pattern, text) => {
  const { index, end } = regexSteps(pattern, text)
  const found = pattern.exec(text)
  expect(index < 0 ? null : text.slice(index, end)).toBe(found?.[0] ?? null)
  expect(index).toBe(found?.index ?? -1)
})

test("a pattern that starts over at every character shows as steps, and the same work gives the same count", () => {
  const steps = (length: number) => stepsOf(() => /\S.*!/.test("x".repeat(length)))
  expect(steps(400)).toBe(steps(400))
  expect(steps(400) / steps(100)).toBeGreaterThan(14)
  const anchored = (length: number) => stepsOf(() => /^\S.*!/.test("x".repeat(length)))
  expect(anchored(400) / anchored(100)).toBeLessThan(5)
})
