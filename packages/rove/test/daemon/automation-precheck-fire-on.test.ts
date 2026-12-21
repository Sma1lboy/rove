import { mkdtempSync, realpathSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { lastPrecheck, precheckHold } from "@sma1lboy/rove-daemon/daemon/automations/automation-precheck.ts"
import { runAutomationOnce } from "@sma1lboy/rove-daemon/daemon/automations/automation-runner.ts"
import type { AutomationPrecheckResult } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { describe, expect, it } from "vitest"
import { NOW, automation, fakeDeps, tempStore } from "./automation-runner-fixtures.ts"

const ok = (stdout = ""): AutomationPrecheckResult => ({
  exitCode: 0,
  timedOut: false,
  stdout,
  stderr: "",
  durationMs: 1,
})
const bad: AutomationPrecheckResult = { exitCode: 1, timedOut: false, stdout: "", stderr: "", durationMs: 1 }
const slow: AutomationPrecheckResult = { exitCode: null, timedOut: true, stdout: "", stderr: "", durationMs: 1 }
const fires = (
  mode: Parameters<typeof precheckHold>[0],
  now: AutomationPrecheckResult,
  prev?: AutomationPrecheckResult,
) => precheckHold(mode, now, prev) === undefined

describe("precheck fire-on", () => {
  it("decides each mode from this check and the last one", () => {
    expect([fires("pass", ok()), fires("pass", bad, ok())]).toEqual([true, false])
    expect([
      fires("change", ok("a")),
      fires("change", ok("a"), ok("a")),
      fires("change", ok("b"), ok("a")),
      fires("change", bad, ok()),
    ]).toEqual([true, false, true, true])
    expect([
      fires("recover", ok()),
      fires("recover", ok(), ok()),
      fires("recover", ok(), bad),
      fires("recover", bad, bad),
    ]).toEqual([false, false, true, false])
    expect([
      fires("break", bad),
      fires("break", slow, ok()),
      fires("break", bad, bad),
      fires("break", ok(), bad),
    ]).toEqual([true, true, false, false])
  })

  it("compares against the last skip or delivery, not a run whose dispatch failed", () => {
    const runs = [
      { status: "dispatch_failed" as const, precheckResult: bad, at: "3" },
      { status: "dispatched" as const, at: "2.5" },
      { status: "skipped_precheck" as const, precheckResult: ok("x"), at: "2" },
    ]
    expect(lastPrecheck(runs)).toEqual({ result: ok("x"), at: "2" })
    expect(lastPrecheck([])).toBeUndefined()
  })

  it("a break routine fires once when the service goes down and hands the session both results", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-fire-on-"))
    const state = join(dir, "state")
    const store = await tempStore()
    const { deps, prompts } = fakeDeps({ store })
    const command = `echo "was=$ROVE_PRECHECK_PREV_STATE"; test "$(cat '${state}')" = up`
    const a = await store.create(automation({ precheck: { command, timeoutSeconds: 10, fireOn: "break" } }))
    const tick = async (value: string) => {
      writeFileSync(state, value)
      return await runAutomationOnce(deps, a, { scheduledFor: NOW, trigger: "scheduled" })
    }

    expect(await tick("up")).toBe("skipped_precheck")
    expect(await tick("down")).toBe("dispatched")
    expect(await tick("down")).toBe("skipped_precheck")
    expect(await tick("up")).toBe("skipped_precheck")
    expect(await tick("down")).toBe("dispatched")

    expect(store.runsFor(a.id).map((r) => r.precheckResult?.stdout.trim())).toEqual([
      "was=pass",
      "was=fail",
      "was=fail",
      "was=pass",
      "was=",
    ])
    expect(prompts).toHaveLength(2)
    expect(prompts[0]).toContain("Fired by precheck (break): the previous check (")
    expect(prompts[0]).toMatch(/exited 0; this one exited 1\.[\s\S]*Before:\nwas=\n\nNow:\nwas=pass/)
  })

  it("a routine with a workDir runs its precheck there and names it in ROVE_ROUTINE_DIR", async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "rove-workdir-")))
    const store = await tempStore()
    const { deps } = fakeDeps({ store })
    const command = 'echo "$ROVE_ROUTINE_DIR|$(pwd -P)"; exit 1'
    const a = await store.create(
      automation({ repo: undefined, workDir: dir, precheck: { command, timeoutSeconds: 10 } }),
    )
    expect(await runAutomationOnce(deps, a, { scheduledFor: NOW, trigger: "scheduled" })).toBe("skipped_precheck")
    expect(store.runsFor(a.id)[0]?.precheckResult?.stdout.trim().split("\n").at(-1)).toBe(`${dir}|${dir}`)
  })
})
