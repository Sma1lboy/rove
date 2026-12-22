import { prMatches } from "@sma1lboy/rove-core/lib/pure/pr/pr-query.ts"
import { nothingSinceMerge } from "@sma1lboy/rove-core/lib/pure/pr/pr-settled.ts"
import { expect, test } from "vitest"

test("a session is found by its PR number, #number or pasted link, and a link never matches another repo", () => {
  const prs = [null, { number: 420, url: "https://github.com/me/app/pull/420" }]
  for (const query of ["420", "#420", "42", "https://github.com/Me/app/pull/420/files", "me/app/pull/420"])
    expect(prMatches(query, prs)).toBe(true)
  for (const query of ["", "20", "v420", "https://github.com/me/api/pull/420", "https://github.com/me/app/pull/42"])
    expect(prMatches(query, prs)).toBe(false)
})

test("a merged PR has nothing after it only when the checkout is clean at its head and no session is its base", () => {
  const pr = { lifecycle: "merged", headSha: "a", baseRef: "main" }
  const clean = { added: 0, deleted: 0, head: "a" }
  expect(nothingSinceMerge(pr, clean, "/r", [])).toBe(true)
  expect(nothingSinceMerge(pr, { ...clean, head: "b" }, "/r", [])).toBe(false)
  expect(nothingSinceMerge(pr, { ...clean, added: 1 }, "/r", [])).toBe(false)
  expect(nothingSinceMerge(pr, null, "/r", [])).toBe(false)
  expect(nothingSinceMerge({ ...pr, lifecycle: "open" }, clean, "/r", [])).toBe(false)
  expect(nothingSinceMerge(pr, clean, "/r", [{ kind: "task", repo: "/r", branch: "main" }])).toBe(false)
})
