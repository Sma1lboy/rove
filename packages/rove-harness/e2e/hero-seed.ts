import { existsSync } from "node:fs"
import { readFile, rename, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { HERO_REPO } from "./hero-env.ts"
import { heroApi, heroRun } from "./hero-fixture.ts"

type Seed = { readonly title: string; readonly prompt: string }

const SEEDS: readonly Seed[] = [
  {
    title: "Add a request timeout",
    prompt: "Add a 5s request timeout to createClient in src/client.ts, then commit it.",
  },
  {
    title: "Retry rate limits",
    prompt: "Treat HTTP 429 as retryable in src/retry.ts and cover it in test/client.test.ts, then commit it.",
  },
]

type Task = { id: string; title: string; worktreePath: string; branch: string }

function tasks(): Task[] {
  return (heroApi(["list"]) as { tasks?: Task[] }).tasks ?? []
}

function committed(task: Task): boolean {
  if (!task.worktreePath) return false
  try {
    return heroRun("git", ["log", "--oneline", "main..HEAD"], task.worktreePath).length > 0
  } catch {
    return false
  }
}

async function trustFolder(path: string): Promise<void> {
  const config = join(homedir(), ".claude.json")
  if (!existsSync(config)) throw new Error(`no ${config} to record folder trust in`)
  const parsed = JSON.parse(await readFile(config, "utf8")) as {
    projects?: Record<string, Record<string, unknown>>
  }
  const projects = parsed.projects ?? (parsed.projects = {})
  if (projects[path]?.hasTrustDialogAccepted === true) return
  projects[path] = { ...projects[path], hasTrustDialogAccepted: true }
  const staged = `${config}.hero-${process.pid}`
  await writeFile(staged, `${JSON.stringify(parsed, null, 2)}\n`)
  await rename(staged, config)
}

function turnStarted(taskId: string): boolean {
  const output = heroApi(["read-output", "--task-id", taskId]) as { source?: string }
  return output.source === "history"
}

function hasLiveEngineTab(taskId: string): boolean {
  const got = heroApi(["get-task", "--task-id", taskId]) as {
    tabs?: { kind?: string; alive?: boolean }[]
  }
  return (got.tabs ?? []).some((tab) => tab.kind === "engine" && tab.alive === true)
}

const existing = new Map(tasks().map((task) => [task.title, task]))
const pending: { id: string; seed: Seed }[] = []
for (const seed of SEEDS) {
  const prior = existing.get(seed.title)
  if (prior && hasLiveEngineTab(prior.id)) {
    console.log(`[hero] reusing session: ${seed.title}`)
    continue
  }
  if (prior) {
    console.log(`[hero] re-opening session (task had no live engine tab): ${seed.title}`)
    heroApi(["send", "--task-id", prior.id, "--prompt", seed.prompt])
    pending.push({ id: prior.id, seed })
    continue
  }
  const created = heroApi(["add", "--repo", HERO_REPO, "--title", seed.title, "--command", "claude", "--worktree-only"]) as {
    taskId?: string
    worktreePath?: string
  }
  if (!created.taskId) throw new Error(`hero seed created no task for ${seed.title}`)
  const worktree = created
  if (!worktree.worktreePath) throw new Error(`hero seed materialized no worktree for ${seed.title}`)
  await trustFolder(worktree.worktreePath)
  console.log(`[hero] starting: ${seed.title} → ${worktree.worktreePath}`)
  heroApi(["send", "--task-id", created.taskId, "--prompt", seed.prompt])
  heroApi(["engine-report", "--task-id", created.taskId, "--tab", "tab-1", "--kind", "turn-start"])
  pending.push({ id: created.taskId, seed })
}

for (const { id, seed } of pending) {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    if (turnStarted(id)) break
    await new Promise((wake) => setTimeout(wake, 5_000))
  }
  if (turnStarted(id)) continue
  console.log(`[hero] re-delivering prompt: ${seed.title}`)
  heroApi(["send", "--task-id", id, "--plain", "--prompt", seed.prompt])
}

const deadline = Date.now() + 12 * 60_000
for (;;) {
  const live = tasks().filter((task) => SEEDS.some((seed) => seed.title === task.title))
  const done = live.filter(committed)
  console.log(`[hero] committed ${done.length}/${SEEDS.length} · ${live.map((task) => task.branch || "…").join(" ")}`)
  if (done.length === SEEDS.length) break
  if (Date.now() > deadline) {
    console.error("[hero] timed out waiting for both turns to commit — inspect the sessions before shooting")
    process.exit(1)
  }
  await new Promise((wake) => setTimeout(wake, 10_000))
}
console.log("[hero] both turns landed")
