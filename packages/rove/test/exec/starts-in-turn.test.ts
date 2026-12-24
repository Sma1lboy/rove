import { LocalExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { expect, it, vi } from "vitest"

const started = vi.hoisted(() => [] as string[])
vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>()
  const spawn = (cmd: string, args: string[], opts: object) => {
    started.push(args.at(-1) ?? "")
    return actual.spawn(cmd, args, opts)
  }
  return { ...actual, spawn, default: { ...actual, spawn } }
})

it("many commands asked for at once are started one at a time, with room for other work in between", async () => {
  const host = new LocalExecHost()
  const names = Array.from({ length: 20 }, (_, i) => String(i))
  const running = names.map((name) => host.run([process.execPath, "-p", name]))
  expect(started).toEqual(["0"])

  const stretches: number[] = []
  while (started.length < names.length) {
    const before = started.length
    await new Promise((resolve) => setImmediate(resolve))
    stretches.push(started.length - before)
  }
  expect(Math.max(...stretches)).toBe(1)
  expect(started).toEqual(names)
  expect((await Promise.all(running)).map((r) => r.stdout.trim())).toEqual(names)
})

it("a command that cannot start does not hold up the ones behind it", async () => {
  const host = new LocalExecHost()
  const [gone, stopped, fine] = await Promise.all([
    host.run(["/nonexistent/command"]),
    host.run([process.execPath, "-p", "1"], { signal: AbortSignal.abort() }),
    host.run([process.execPath, "-p", "2"]),
  ])
  expect([gone.exitCode, stopped.exitCode]).toEqual([-1, -1])
  expect(fine.stdout.trim()).toBe("2")
})
