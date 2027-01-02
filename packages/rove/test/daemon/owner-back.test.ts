import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { OWNER_BACK, cronAt } from "@sma1lboy/rove-daemon/daemon/automations/automation-event-contracts.ts"
import { runAutomationOnce } from "@sma1lboy/rove-daemon/daemon/automations/automation-runner.ts"
import {
  OWNER_AWAY_MS,
  chatMovedAt,
  dispatchOwnerBack,
  markOwnerActive,
  ownerActiveAt,
  ownerBackAt,
} from "@sma1lboy/rove-daemon/daemon/automations/owner-activity.ts"
import type { DaemonTask } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { headlessLiveDir } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { NOW, fakeDeps, tempStore } from "./automation-runner-fixtures.ts"

let home: string
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-owner-back-"))
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const MIN = 60_000

describe("the owner coming back to Rove", () => {
  it("counts as back once per return, at any hour, and across a daemon restart", () => {
    const threeAm = new Date(2026, 11, 26, 3, 0).getTime()
    expect(ownerActiveAt(home)).toBeNull()
    expect(markOwnerActive(home, threeAm - OWNER_AWAY_MS - MIN)).toMatchObject({ back: false })
    expect(markOwnerActive(home, threeAm)).toMatchObject({ back: true })
    expect(markOwnerActive(home, threeAm + MIN)).toMatchObject({ back: false })
    expect(markOwnerActive(home, threeAm + 50 * MIN)).toMatchObject({ back: false })
    expect(ownerActiveAt(home)).toBe(threeAm + 50 * MIN)
    expect(ownerBackAt(home)).toBeNull()
    markOwnerActive(home, threeAm + 5 * 60 * MIN)
    markOwnerActive(home, threeAm + 6 * 60 * MIN)
    expect(ownerBackAt(home)).toBe(threeAm + 5 * 60 * MIN)
  })

  it("knows how long a chat has been still from its file, not from when the daemon started", () => {
    const dir = headlessLiveDir(home)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "T-1.tab-1.json"), "{}")
    utimesSync(join(dir, "T-1.tab-1.json"), NOW / 1000, (NOW - 90 * MIN) / 1000)
    expect(chatMovedAt("T-1", "tab-1", home)).toBe(NOW - 90 * MIN)
    expect(chatMovedAt("T-2", "tab-1", home)).toBeUndefined()
  })

  it("wakes one bot: the one last worked with, of those idle for two hours whose list is not empty", async () => {
    const store = await tempStore()
    const tasks = ["T-OLD", "T-LATEST", "T-EMPTY", "T-BUSY"]
    const woken: string[] = []
    const { deps } = fakeDeps({
      store,
      tasks: Object.fromEntries(
        tasks.map((id) => [id, { id, worktreePath: home, kind: "dir", vendor: "claude" } as DaemonTask]),
      ),
      deliverTab: async (target) => {
        woken.push(target.id)
        return { outcome: "delivered", tabId: target.tabId }
      },
    })
    for (const taskId of tasks)
      await store.create({
        name: taskId,
        prompt: "unfinished",
        target: { kind: "existing-tab", taskId, tabId: "tab-1" },
        eventTriggers: [{ kind: "local", filter: { event: OWNER_BACK } }],
        ...(taskId === "T-EMPTY" ? { precheck: { command: "false", timeoutSeconds: 10 } } : {}),
        missedRunGraceMinutes: 60,
      })
    const ran: Record<string, number> = {
      "T-OLD": NOW - 9 * OWNER_AWAY_MS,
      "T-LATEST": NOW - 3 * OWNER_AWAY_MS,
      "T-EMPTY": NOW - 2 * OWNER_AWAY_MS,
      "T-BUSY": NOW - 10 * MIN,
    }
    await dispatchOwnerBack(deps, (id) => ran[id], { back: true, last: null })
    expect(woken).toEqual(["T-LATEST"])
  })

  it("raises once, on the next return however short the absence, what came due while the owner was away", async () => {
    const store = await tempStore()
    const here = join(home, "here")
    const woken: string[] = []
    const { deps } = fakeDeps({
      store,
      tasks: Object.fromEntries(
        ["T-DUE", "T-OTHER"].map((id) => [id, { id, worktreePath: home, kind: "dir", vendor: "claude" } as DaemonTask]),
      ),
      deliverTab: async (target) => {
        woken.push(target.id)
        return { outcome: "delivered", tabId: target.tabId }
      },
    })
    const make = (taskId: string) =>
      store.create({
        name: taskId,
        prompt: "unfinished",
        schedule: cronAt(NOW),
        target: { kind: "existing-tab", taskId, tabId: "tab-1" },
        eventTriggers: [{ kind: "local", filter: { event: OWNER_BACK } }],
        precheck: { command: `test -e '${here}'`, timeoutSeconds: 10 },
        missedRunGraceMinutes: 60,
      })
    const due = await make("T-DUE")
    await make("T-OTHER")
    markOwnerActive(home, NOW - 59 * MIN)
    expect(await runAutomationOnce(deps, due, { trigger: "scheduled", scheduledFor: NOW })).toBe("skipped_precheck")

    writeFileSync(here, "")
    const comeBack = (at: number) =>
      dispatchOwnerBack({ ...deps, now: () => at }, () => NOW - 80 * MIN, markOwnerActive(home, at))
    await comeBack(NOW + 5 * MIN)
    expect(woken).toEqual(["T-DUE"])
    await comeBack(NOW + 6 * MIN)
    await comeBack(NOW + 40 * MIN)
    expect(woken).toEqual(["T-DUE"])
  })
})
