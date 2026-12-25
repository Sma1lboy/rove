import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { OWNER_BACK } from "@sma1lboy/rove-daemon/daemon/automations/automation-event-contracts.ts"
import {
  OWNER_AWAY_MS,
  chatMovedAt,
  dispatchOwnerBack,
  markOwnerActive,
  ownerActiveAt,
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
    expect(markOwnerActive(home, threeAm - OWNER_AWAY_MS - MIN)).toEqual({ back: false })
    expect(markOwnerActive(home, threeAm)).toEqual({ back: true })
    expect(markOwnerActive(home, threeAm + MIN)).toEqual({ back: false })
    expect(markOwnerActive(home, threeAm + 50 * MIN)).toEqual({ back: false })
    expect(ownerActiveAt(home)).toBe(threeAm + 50 * MIN)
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
    await dispatchOwnerBack(deps, (id) => ran[id])
    expect(woken).toEqual(["T-LATEST"])
  })
})
