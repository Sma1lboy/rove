import { mergedProjectLabel, projectLabel, repoIdLabel } from "@sma1lboy/rove-core/lib/pure/repo-label.ts"
import { expect, it } from "vitest"

const one = { id: "root:aaa", path: "/Users/me/work/code/app" }
const two = { id: "root:bbb", path: "/Users/me/play/code/app" }
const hosted = { id: "github.com/acme/app", path: "/srv/app" }

it("names a repo with no remote by its folder, and by as many parents as tell two apart", () => {
  const all = [one, two, hosted]
  expect(all.map((repo) => repoIdLabel(repo, all))).toEqual(["work/code/app", "play/code/app", "github.com/acme/app"])
  expect(repoIdLabel(one, [one, hosted])).toBe("app")
  expect(repoIdLabel({ id: "root:ccc", path: "C:\\work\\app" }, [])).toBe("app")
})

it("tells the same three apart as project headers", () => {
  const all = [one, two, hosted].map(({ id, path }) => ({ repo: path, repoId: id }))
  expect(all.map((repo) => mergedProjectLabel(repo, all))).toEqual(["work/code/app", "play/code/app", "acme/app"])
})

it("stops at the whole path when one folder sits inside another's path", () => {
  expect(projectLabel("/code/app", ["/x/code/app"])).toBe("code/app")
  expect(projectLabel("/x/code/app", ["/code/app"])).toBe("x/code/app")
})
