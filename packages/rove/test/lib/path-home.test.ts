import path from "node:path"
import { resolve } from "node:path"
import { expandTilde } from "@sma1lboy/rove-core/lib/node/path-home.ts"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

let prevHome: string | undefined
const HOME = path.join(path.sep, "tmp", "rove-home-fixture")

beforeEach(() => {
  prevHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = HOME
})

afterEach(() => {
  if (prevHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = prevHome
})

describe("expandTilde", () => {
  test("expands a bare `~` to the home directory", () => {
    expect(expandTilde("~")).toBe(HOME)
  })

  test("does not expand `~user` (no username lookup)", () => {
    expect(expandTilde("~user/repo")).toBe("~user/repo")
    expect(expandTilde("~-foo")).toBe("~-foo")
  })

  test("the regression: resolving a quoted `~/repo` no longer yields `<cwd>/~/repo`", () => {
    const cwd = "/some/cwd"
    expect(resolve(cwd, expandTilde("~/repo"))).toBe(path.join(HOME, "repo"))
    expect(resolve(cwd, expandTilde("~/repo"))).not.toContain("~")
  })
})
