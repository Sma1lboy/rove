import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { AutomationsStore } from "@sma1lboy/rove-daemon/daemon/automations/automations-store.ts"
import type { Automation, AutomationPatch } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { describe, expect, it } from "vitest"

type DeepRequired<T> = {
  [K in keyof T]-?: NonNullable<T[K]> extends string | number | boolean
    ? NonNullable<T[K]>
    : DeepRequired<NonNullable<T[K]>>
}

const NOW = new Date(2026, 6, 31, 10, 0, 0).getTime()

const FULL: Omit<DeepRequired<Automation>, "id" | "nextRunAt" | "createdAt" | "updatedAt" | "target"> = {
  engineFallback: "claude,codex",
  engineRoute: { active: "claude", holds: { codex: { until: NOW, reason: "quota" } } },
  restartEngine: true,
  failureStreak: { runNumber: 1, count: 1, repeats: 1, reason: "offline", retryAt: new Date(NOW).toISOString() },
  name: "nightly audit",
  repo: "/repo",
  workDir: "/bots/desk",
  prompt: "run the audit",
  vendor: "codex",
  model: "gpt-5.5",
  modelEffort: "high",
  schedule: "0 9 * * *",
  eventTriggers: [{ kind: "ci_failed", filter: { branch: "main", event: "ci_failed", action: "failing" } }],
  precheck: { command: "git fetch --dry-run", timeoutSeconds: 45, fireOn: "recover" },
  script: { command: "./sweep.sh", timeoutSeconds: 30 },
  notify: true,
  webhook: { secret: "s3cret-a" },
  baseRef: "release/1.x",
  persistentSession: true,
  newConversation: true,
  scrubEnv: true,
  envAllow: ["GITHUB_TOKEN", "AWS_REGION"],
  sessionTaskId: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
  tag: "bot",
  enabled: true,
  missedRunGraceMinutes: 15,
  lastOccurrenceAt: "2026-07-30T09:00:00.000Z",
}

const PATCH: Omit<DeepRequired<AutomationPatch>, "target"> = {
  engineFallback: "codex,claude",
  name: "renamed",
  prompt: "run the other audit",
  vendor: "claude",
  model: "opus",
  modelEffort: "low",
  schedule: "*/15 * * * *",
  eventTriggers: [{ kind: "local", filter: { branch: "release/*", event: "deploy", action: "done" } }],
  precheck: { command: "true", timeoutSeconds: 5, fireOn: "change" },
  script: { command: "./other.sh", timeoutSeconds: 9 },
  notify: false,
  webhook: { secret: "s3cret-b" },
  baseRef: "main",
  enabled: false,
  missedRunGraceMinutes: 120,
  persistentSession: false,
  newConversation: false,
  scrubEnv: false,
  envAllow: ["OPENAI_API_KEY"],
  sessionTaskId: "01ARZ3NDEKTSV4RRFFQ69G5FAW",
  tag: "mine",
}

const BOUND: DeepRequired<Pick<Automation, "target">> = {
  target: { kind: "existing-tab", taskId: "external-task", tabId: "tab-2" },
}

function tempPath(): string {
  return join(mkdtempSync(join(tmpdir(), "rove-automations-fields-")), "automations.json")
}

describe("Automation field round-trip", () => {
  it("binding, preserving and clearing the target survive separate daemon restarts", async () => {
    const path = tempPath()
    const store = new AutomationsStore(path, () => NOW)
    await store.init()
    const created = await store.create(FULL)
    await store.update(created.id, {
      ...BOUND,
      vendor: null,
      model: null,
      modelEffort: null,
      baseRef: null,
      persistentSession: false,
    })
    await store.update(created.id, { name: "bound" })
    const rebound = new AutomationsStore(path, () => NOW)
    await rebound.init()
    expect(rebound.get(created.id)).toMatchObject(BOUND)
    expect(rebound.get(created.id)).not.toHaveProperty("vendor")
    expect(rebound.get(created.id)).not.toHaveProperty("sessionTaskId")
    await rebound.update(created.id, { target: null })
    const cleared = new AutomationsStore(path, () => NOW)
    await cleared.init()
    expect(cleared.get(created.id)).not.toHaveProperty("target")
  })

  it("every field survives create → daemon restart → get", async () => {
    const path = tempPath()
    const store = new AutomationsStore(path, () => NOW)
    await store.init()
    const created = await store.create(FULL)

    const reborn = new AutomationsStore(path, () => NOW)
    await reborn.init()
    expect(reborn.get(created.id)).toEqual(created)
    expect(created).toMatchObject(FULL)
  })

  it("every AutomationPatch key mutates through update()", async () => {
    const store = new AutomationsStore(tempPath(), () => NOW)
    await store.init()
    const created = await store.create(FULL)
    const updated = await store.update(created.id, PATCH)
    expect(updated).toMatchObject(PATCH)
    const unchanged = (Object.keys(PATCH) as (keyof typeof PATCH)[]).filter(
      (key) => JSON.stringify(created[key]) === JSON.stringify(PATCH[key]),
    )
    expect(unchanged).toEqual([])
  })

  it("nullable patch keys clear the field on disk, not just in memory", async () => {
    const path = tempPath()
    const store = new AutomationsStore(path, () => NOW)
    await store.init()
    const created = await store.create(FULL)
    await store.update(created.id, {
      precheck: null,
      baseRef: null,
      sessionTaskId: null,
      model: null,
      modelEffort: null,
      webhook: null,
      eventTriggers: null,
      envAllow: null,
    })

    const reborn = new AutomationsStore(path, () => NOW)
    await reborn.init()
    const loaded = reborn.get(created.id)
    expect(loaded).not.toHaveProperty("precheck")
    expect(loaded).not.toHaveProperty("baseRef")
    expect(loaded).not.toHaveProperty("sessionTaskId")
    expect(loaded).not.toHaveProperty("model")
    expect(loaded).not.toHaveProperty("modelEffort")
    expect(loaded).not.toHaveProperty("webhook")
    expect(loaded).not.toHaveProperty("eventTriggers")
    expect(loaded).not.toHaveProperty("envAllow")
  })

  it("an event-only routine (no schedule) survives a daemon restart", async () => {
    const path = tempPath()
    const store = new AutomationsStore(path, () => NOW)
    await store.init()
    const { schedule: _schedule, ...eventOnly } = FULL
    const created = await store.create(eventOnly)
    expect(created).not.toHaveProperty("schedule")
    expect(created).not.toHaveProperty("nextRunAt")

    const reborn = new AutomationsStore(path, () => NOW)
    await reborn.init()
    expect(reborn.get(created.id)).toEqual(created)
  })

  it("a projectless routine (no repo) survives a daemon restart", async () => {
    const path = tempPath()
    const store = new AutomationsStore(path, () => NOW)
    await store.init()
    const { repo: _repo, baseRef: _baseRef, ...projectless } = FULL
    const created = await store.create(projectless)
    expect(created).not.toHaveProperty("repo")

    const reborn = new AutomationsStore(path, () => NOW)
    await reborn.init()
    expect(reborn.get(created.id)).toEqual(created)
    expect(reborn.get(created.id)).not.toHaveProperty("repo")
  })
})
