import { execFileSync } from "node:child_process"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import {
  assertFixtureIsolation,
  buildFixtureEnv,
  fixturePaths,
  seedGitRepo,
} from "../../rove/scripts/fixture-core.ts"

export interface ScaleSize {
  readonly live: number
  readonly archived: number
  readonly bigTranscripts: number
  readonly bigMb: number
}

export interface ScaleHome {
  readonly env: Record<string, string>
  readonly live: readonly string[]
  readonly big: readonly string[]
  readonly transcriptOf: (taskId: string) => string
  readonly line: (taskId: string, n: number, text: string) => string
  readonly close: () => void
}

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
const START = Date.parse("2026-12-01T00:00:00.000Z")
const WORDS =
  "daemon bridge worktree session engine status push render sidebar transcript panel branch review merge build test latency cache socket frame".split(
    " ",
  )

const taskIdOf = (n: number): string => {
  let tail = ""
  for (let v = n, i = 0; i < 6; i++, v = Math.floor(v / 32)) tail = ALPHABET[v % 32] + tail
  return `01MA00000000PERFSCA0${tail}`
}
const sessionIdOf = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const words = (seed: number, count: number): string =>
  Array.from({ length: count }, (_, i) => WORDS[(seed * 7 + i * i * 3 + i) % WORDS.length]).join(" ")

function row(n: number, taskId: string, sessionId: string, cwd: string, role: "user" | "assistant", content: unknown) {
  return JSON.stringify({
    parentUuid: null,
    isSidechain: false,
    type: role,
    message: {
      role,
      content,
      ...(role === "assistant" ? { id: `msg_${taskId}_${n}`, type: "message", model: "claude-opus-5-6" } : {}),
    },
    uuid: `${sessionId.slice(0, 24)}${String(n).padStart(12, "0")}`,
    timestamp: new Date(START + n * 1000).toISOString(),
    cwd,
    sessionId,
    version: "2.1.335",
    userType: "external",
  })
}

function transcript(taskId: string, sessionId: string, cwd: string, bytes: number): string {
  const lines: string[] = []
  let size = 0
  for (let n = 0; size < bytes; n += 4) {
    const id = `toolu_${taskId}_${n}`
    const turn = [
      row(n, taskId, sessionId, cwd, "user", `Question ${n}: ${words(n, 30)}`),
      row(n + 1, taskId, sessionId, cwd, "assistant", [
        { type: "tool_use", id, name: "Bash", input: { command: `rg ${words(n, 4)}`, description: words(n, 5) } },
      ]),
      row(n + 2, taskId, sessionId, cwd, "user", [
        { type: "tool_result", tool_use_id: id, content: words(n, 700) },
      ]),
      row(n + 3, taskId, sessionId, cwd, "assistant", [
        {
          type: "text",
          text: `Answer ${n} ${taskId.slice(-4)}: ${words(n, 60)}\n\n- ${words(n + 1, 12)}\n- \`${words(n + 2, 3)}\`\n\n\`\`\`ts\nconst x${n} = "${words(n + 3, 8)}"\n\`\`\`\n`,
        },
      ]),
    ]
    for (const line of turn) {
      lines.push(line)
      size += line.length + 1
    }
  }
  return `${lines.join("\n")}\n`
}

export async function createScaleHome(size: ScaleSize): Promise<ScaleHome> {
  const root = realpathSync(mkdtempSync("/tmp/rove-scale-"))
  const paths = fixturePaths(root, "repo-0")
  const env = buildFixtureEnv({ root, home: paths.home, ports: {}, homePolicy: "redirect" })
  const state = join(paths.home, ".rove")
  const config = join(paths.configDir, "rove")
  for (const dir of [state, config, join(root, "bin"), join(root, "wt")]) mkdirSync(dir, { recursive: true })
  const engine = join(root, "bin", "claude")
  writeFileSync(engine, "#!/bin/sh\nprintf 'ready\\n'\nwhile IFS= read -r line; do :; done\n")
  chmodSync(engine, 0o755)
  const repos = Array.from({ length: 4 }, (_, i) => join(root, `repo-${i}`))
  for (const repo of repos) {
    await seedGitRepo(repo, [{ path: "README.md", body: "# scale\n" }], [{ message: "init", paths: ["README.md"] }], env)
  }

  const tasks: unknown[] = []
  const tabs: Record<string, unknown> = {}
  const live: string[] = []
  const files = new Map<string, { path: string; cwd: string; sessionId: string }>()
  const total = size.live + size.archived
  for (let n = 0; n < total; n++) {
    const id = taskIdOf(n)
    const archived = n >= size.live
    const repo = repos[n % repos.length] as string
    const cwd = join(root, "wt", `w${n}`)
    const at = new Date(START - n * 3_600_000).toISOString()
    const pr = (k: number) => ({
      url: `https://github.com/example/scale/pull/${n * 10 + k}`,
      source: "auto",
      status: {
        number: n * 10 + k,
        url: `https://github.com/example/scale/pull/${n * 10 + k}`,
        title: `perf(${WORDS[n % WORDS.length]}): ${words(n + k, 9)}`,
        lifecycle: archived ? "merged" : "open",
        checkState: "passing",
        additions: 120,
        deletions: 40,
        fetchedAt: at,
      },
    })
    if (!archived) {
      live.push(id)
      execFileSync("git", ["worktree", "add", "-q", "-b", `perf/${n}`, cwd], { cwd: repo, env })
      const sessionId = sessionIdOf(n)
      const dir = join(paths.home, ".claude", "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"))
      mkdirSync(dir, { recursive: true })
      const path = join(dir, `${sessionId}.jsonl`)
      writeFileSync(path, transcript(id, sessionId, cwd, n < size.bigTranscripts ? size.bigMb * 1024 * 1024 : 200_000))
      files.set(id, { path, cwd, sessionId })
      tabs[`terminalTabs.${id}`] = {
        tabs: [{ kind: "engine", id: "tab-1", title: null, ordinal: 1, sessionId, spawned: true }],
        activeId: "tab-1",
        nextOrdinal: 2,
      }
    }
    tasks.push({
      id,
      title: `Session ${n} ${words(n, 5)}`,
      repo,
      branch: archived ? "" : `perf/${n}`,
      worktreePath: archived ? "" : cwd,
      status: archived ? "done" : "backlog",
      pinned: false,
      kind: "task",
      vendor: "claude",
      command: engine,
      model: "claude-opus-5-6",
      prompt: words(n, 400),
      ...(n % 4 === 0 ? { sessionPrs: Array.from({ length: 1 + (n % 5) }, (_, k) => pr(k)) } : {}),
      ...(n % 9 === 0 ? { report: { summary: words(n, 40), at } } : {}),
      ...(archived ? { archived: true } : {}),
      createdAt: at,
      updatedAt: at,
    })
  }
  writeFileSync(join(state, "tasks.json"), JSON.stringify({ version: 3, tasks, removed: [] }))
  writeFileSync(
    join(config, "state.json"),
    JSON.stringify({ welcomed: true, "hints.termEngine.seen": true, skillHintSeen: "1", savedRepos: repos, ...tabs }),
  )

  const at = (taskId: string) => {
    const file = files.get(taskId)
    if (!file) throw new Error(`no transcript for ${taskId}`)
    return file
  }
  return {
    env,
    live,
    big: live.slice(0, size.bigTranscripts),
    transcriptOf: (taskId) => at(taskId).path,
    line: (taskId, n, text) => `${row(n, taskId, at(taskId).sessionId, at(taskId).cwd, "assistant", [{ type: "text", text }])}\n`,
    close() {
      assertFixtureIsolation(paths.home, root)
      for (const pidFile of [paths.daemonPidPath, paths.ptyPidPath]) {
        try {
          process.kill(Number.parseInt(readFileSync(pidFile, "utf8"), 10), "SIGTERM")
        } catch {}
      }
      Bun.sleepSync(1500)
      rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
    },
  }
}
