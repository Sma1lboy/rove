import { rideOverRestart } from "@sma1lboy/rove-api/cli/api/runtime/over-restart.ts"
import { describe, expect, it } from "vitest"

const refused = () => Object.assign(new Error("connect ENOENT /d.sock"), { syscall: "connect", code: "ENOENT" })
const cut = () => new Error("daemon connection closed")

function restarting(first: () => Error) {
  const asked: string[] = []
  const client = {
    request: async <T>(name: string): Promise<T> => {
      asked.push(name)
      if (asked.length === 1) throw first()
      return "answer" as T
    },
  }
  return { asked, client: rideOverRestart(client, async () => asked.push("(up again)")) }
}

describe("a command whose daemon restarts while it runs", () => {
  it("asks again once the daemon is back, when the request never left", async () => {
    const { asked, client } = restarting(refused)
    expect(await client.request("task.create")).toBe("answer")
    expect(asked).toEqual(["task.create", "(up again)", "task.create"])
  })

  it("asks again for a request that is safe to repeat and was cut off", async () => {
    const { asked, client } = restarting(cut)
    expect(await client.request("task.ensureWorktree")).toBe("answer")
    expect(asked).toEqual(["task.ensureWorktree", "(up again)", "task.ensureWorktree"])
  })

  it("never repeats a cut-off request that may already have been done", async () => {
    const { asked, client } = restarting(cut)
    await expect(client.request("task.create")).rejects.toThrow("daemon connection closed")
    expect(asked).toEqual(["task.create"])
  })
})
