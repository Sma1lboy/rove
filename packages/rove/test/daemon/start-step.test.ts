import { expect, it, vi } from "vitest"

const gate = vi.hoisted(() => ({ open: () => {} }))
vi.mock("node:fs/promises", async (real) => {
  const fs = await real<typeof import("node:fs/promises")>()
  return {
    ...fs,
    stat: (path: string) => {
      if (path !== "/stuck") return fs.stat(path)
      return new Promise((_, no) => {
        gate.open = () => no(new Error("gone"))
      })
    },
  }
})

const { startStep } = await import("@sma1lboy/rove-daemon/daemon/runtime/start-step.ts")
const { warmRepoIds } = await import("@sma1lboy/rove-daemon/repo-id.ts")

it("a start held up by a folder that does not answer says which one, then how long it took", async () => {
  const lines: string[] = []
  const waiting = new Set<string>()
  const started = startStep(
    () => `reading ${[...waiting]}`,
    () => warmRepoIds(["/stuck", "/missing-workspace"], undefined, waiting),
    (line) => lines.push(line),
    50,
  )
  await vi.waitFor(() => expect(lines).toHaveLength(1))
  expect(lines[0]).toMatch(/^still reading \/stuck after /)
  gate.open()
  await started
  expect(lines[1]).toMatch(/ took \d/)

  await startStep(
    () => "quick",
    () => 1,
    (line) => lines.push(line),
  )
  expect(lines).toHaveLength(2)
})
