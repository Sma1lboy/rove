import { describe, expect, it } from "vitest"
import { createSpecFetcher } from "../pty-spec.mjs"


describe("createSpecFetcher", () => {
  it("builds the command from the harness override", async () => {
    const fetchSpec = createSpecFetcher({
      env: { ROVE_PTY_DEV_COMMAND: "bun run dev:mock", ROVE_PTY_DEV_CWD: "/tmp/fixture" },
    })

    expect(await fetchSpec("task-1", "engine")).toEqual({
      cwd: "/tmp/fixture",
      command: ["/bin/sh", "-lc", "bun run dev:mock"],
    })
  })

  it("resolves the same spec in shell mode — mode no longer selects a route", async () => {
    const fetchSpec = createSpecFetcher({ env: { ROVE_PTY_DEV_COMMAND: "bun run dev:mock", ROVE_PTY_DEV_CWD: "/tmp/f" } })

    expect(await fetchSpec("task-1", "shell")).toEqual(await fetchSpec("task-1", "engine"))
  })

  it("throws naming the variable when it is unset, rather than resolving undefined", async () => {
    const fetchSpec = createSpecFetcher({ env: {} })

    await expect(fetchSpec("task-1", "engine")).rejects.toThrow("ROVE_PTY_DEV_COMMAND is unset")
  })
})
