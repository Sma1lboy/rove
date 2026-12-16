import { expect, test } from "bun:test"
import { mkdtempSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createComputerOps } from "../src/ops/machines/computers.ts"

const call = (ops: ReturnType<typeof createComputerOps>, name: string, args: Record<string, unknown> = {}) =>
  ops[name]?.run(args, {} as never) as Promise<{ computers: unknown[] }>

test("a paired computer is kept across bridges, replaced by a new pairing and forgotten on request", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "rove-computers-")), "bridge", "computers.json")
  const ops = createComputerOps(() => path)
  const desk = { server: "https://relay.example", code: "room-1", token: "t1", name: "desk" }

  expect(await call(ops, "computers.list")).toEqual({ computers: [] })
  await call(ops, "computers.remember", { ...desk, server: "https://relay.example/#x" })
  await call(ops, "computers.remember", { ...desk, token: "t2" })
  expect(
    await call(
      createComputerOps(() => path),
      "computers.list",
    ),
  ).toEqual({ computers: [{ ...desk, token: "t2" }] })
  expect(statSync(path).mode & 0o777).toBe(0o600)

  expect(await call(ops, "computers.forget", { server: desk.server, code: desk.code })).toEqual({ computers: [] })
  await expect(call(ops, "computers.remember", { ...desk, server: "file:///etc" })).rejects.toThrow("http")
})
