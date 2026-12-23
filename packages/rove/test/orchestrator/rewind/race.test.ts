import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { expect, test } from "vitest"

const ROUNDS = process.env.ROVE_REWIND_ROUNDS ?? "15"

test.each([
  ["this computer", "0"],
  ["another computer", "1"],
])(
  "nothing anyone writes, moves or stages while going back is lost on %s",
  (_where, host) => {
    const script = fileURLToPath(new URL("./race.ts", import.meta.url))
    const run = spawnSync("bun", [script, ROUNDS, host], { encoding: "utf8" })
    expect(run.stderr + run.stdout).toMatch(/"rounds"/)
    const { lost, written, wentBack } = JSON.parse(run.stdout.trim().split("\n").at(-1) ?? "{}")
    expect(lost).toEqual([])
    expect(Math.min(written, wentBack)).toBeGreaterThan(0)
  },
  600_000,
)
