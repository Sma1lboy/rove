import { describe, expect, test } from "bun:test"
import { docOps } from "../src/ops/files/docs.ts"
import type { BridgeApi } from "../src/ops/types.ts"
import { run } from "./ops-harness.ts"

const codeOf = async (asked: Promise<unknown>): Promise<string> =>
  asked.then(
    () => "no error",
    (err: { code?: string }) => err.code ?? String(err),
  )

describe("project documents", () => {
  test("a save carries the version it was based on, and only what the daemon knows", async () => {
    const { calls } = await run(docOps, "doc.write", { taskId: "t1", name: "a.md", text: "", base: "r1", dir: "/etc" })
    expect(calls).toEqual([
      { kind: "rpc", name: "doc.write", payload: { taskId: "t1", name: "a.md", text: "", base: "r1" } },
    ])
  })

  test("text that is missing or too large never reaches the daemon", async () => {
    const write = (text?: string) => run(docOps, "doc.write", { taskId: "t1", name: "a.md", text })
    expect(await codeOf(write())).toBe("BAD_ARGS")
    expect(await codeOf(write("x".repeat(4 * 1024 * 1024 + 1)))).toBe("TOO_LARGE")
  })

  test("history asks by version number and keeps 'from the start' apart from 'the one before'", async () => {
    const asked = async (op: string, args: Record<string, unknown>) =>
      (await run(docOps, op, { taskId: "t1", name: "a.md", ...args })).calls[0]
    expect(await asked("doc.changes", { from: null, to: 4 })).toMatchObject({ payload: { from: null, to: 4 } })
    expect(await asked("doc.changes", { to: 4 })).toEqual({
      kind: "rpc",
      name: "doc.changes",
      payload: { taskId: "t1", name: "a.md", to: 4 },
    })
    expect(await asked("doc.restoreVersion", { version: 2, base: "r1" })).toMatchObject({
      payload: { version: 2, base: "r1" },
    })
    for (const version of [undefined, 0, "2", 1.5])
      expect(await codeOf(run(docOps, "doc.restoreVersion", { taskId: "t1", name: "a.md", version }))).toBe("BAD_ARGS")
  })

  test("a machine on an older Rove says so with its own code", async () => {
    const api: BridgeApi = {
      verb: async () => {
        throw new Error("no verbs here")
      },
      rpc: async (name) => {
        throw new Error(`unknown daemon request: ${name}`)
      },
    }
    const asked = docOps["doc.list"]?.run({ taskId: "t1" }, { api })
    expect(await codeOf(Promise.resolve(asked))).toBe("DOC_UNSUPPORTED")
  })
})
