import { repoFilter } from "@sma1lboy/rove-api/cli/api/handlers/handler-helpers.ts"
import { ApiError } from "@sma1lboy/rove-api/cli/api/verbs/types.ts"
import { describe, expect, it } from "vitest"
import { stubRuntime } from "./api-handler-fixtures.ts"

function runtimeWhere(readable: readonly string[]) {
  return stubRuntime({
    resolveRepoRoot: async (path) => path,
    isUsableRepo: async (path) => readable.includes(path),
    inspectRepo: async (path) => ({ root: path, usable: readable.includes(path) }),
  })
}

describe("repoFilter", () => {
  it("matches native task paths to a Git-spelled Windows repo filter", async () => {
    const filter = await repoFilter(runtimeWhere(["C:/repo"]), "C:/repo", ["C:\\repo\\"])
    expect(filter.matches("C:\\repo\\")).toBe(true)
    expect(filter.unresolvableRepos).toEqual([])
  })
  it("refuses when the --repo target itself does not resolve", async () => {
    await expect(repoFilter(runtimeWhere([]), "/repos/gone", [])).rejects.toBeInstanceOf(ApiError)
    await expect(repoFilter(runtimeWhere([]), "/repos/gone", [])).rejects.toThrow("/repos/gone")
  })

  it("names the task repos it could not resolve instead of dropping them", async () => {
    const filter = await repoFilter(runtimeWhere(["/repos/new"]), "/repos/new", ["/repos/old", "/repos/old"])
    expect(filter.matches("/repos/old")).toBe(false)
    expect(filter.unresolvableRepos).toEqual(["/repos/old"])
  })
})
