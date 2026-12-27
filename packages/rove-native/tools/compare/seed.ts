import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { chmod, mkdir, readFile, realpath, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { type Home, api, homeEnv, rove, sh, stopHome, worktree } from "../../../rove-harness/e2e/tour/seed.ts"
import { writeFixtureWebToken } from "../../../rove/scripts/fixture-core.ts"
import { CHATS, type Line, MODEL } from "./chats.ts"

const STAND_IN =
  "#!/bin/bash\necho 'A stand-in engine: this home runs no model.'\nwhile IFS= read -r line; do :; done\n"

const DEMO_OUTPUT = `#!/bin/bash
printf '\\033[1mBuild report\\033[0m  \\033[2mdim text\\033[0m  \\033[4munderlined\\033[0m  \\033[3mitalic\\033[0m  \\033[7m inverse \\033[0m\\n'
for i in 0 1 2 3 4 5 6 7; do printf '\\033[3%sm color%s \\033[0m' $i $i; done; echo
for i in 0 1 2 3 4 5 6 7; do printf '\\033[9%sm bright%s\\033[0m' $i $i; done; echo
for i in 0 1 2 3 4 5 6 7; do printf '\\033[4%sm      \\033[0m' $i; done; echo
printf '\\033[38;2;217;119;87mtrue color\\033[0m  \\033[48;5;24m 256 colors \\033[0m\\n'
echo '┌──────────────┬────────┐'
echo '│ 中文宽字符   │ 128 kB │'
echo '├──────────────┼────────┤'
echo '│ vendor.js    │ 640 kB │'
echo '└──────────────┴────────┘'
echo '-> => != === >= ✓ ✗ ● █▓▒░ ❯'
exec bash --norc --noprofile -i
`

export interface Seeded {
  readonly home: Home
  readonly ids: Map<string, string>
}

async function baseHome(name: "empty" | "full", root: string, roveDir: string): Promise<Home> {
  const home: Home = { name, root, home: join(root, "home"), env: homeEnv(root), roveDir }
  const bins = join(home.home, ".stand-ins")
  await mkdir(join(home.home, ".runtime"), { recursive: true })
  await chmod(join(home.home, ".runtime"), 0o700)
  await mkdir(bins, { recursive: true })
  await writeFile(join(bins, "scutil"), "#!/bin/sh\necho 'Demo Mac'\n", { mode: 0o755 })
  for (const engine of ["claude", "codex"]) await writeFile(join(bins, engine), STAND_IN, { mode: 0o755 })
  await writeFile(join(bins, "demo-output"), DEMO_OUTPUT, { mode: 0o755 })
  await writeFixtureWebToken(home.home)
  const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
  await writeState(home, {
    "app.lastRunVersion": version,
    welcomed: true,
    skillHintSeen: "1",
    "hints.statusMark.seen": true,
    "hints.termEngine.seen": true,
    "update.notify": "off",
    "notifications.sound.enabled": false,
    "notifications.toast.enabled": false,
    "engineCommand.claude": join(bins, "claude"),
    "engineCommand.codex": join(bins, "codex"),
  })
  return home
}

async function writeState(home: Home, state: Record<string, unknown>): Promise<void> {
  const dir = join(home.home, ".config", "rove")
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, "state.json"), `${JSON.stringify(state, null, 2)}\n`)
}

async function repo(home: Home, name: string): Promise<string> {
  const dir = join(home.root, name)
  await mkdir(join(dir, "src"), { recursive: true })
  sh(
    home.root,
    dir,
    `git init -q -b main
printf '# ${name}\\n\\nDemo project.\\n' > README.md
printf 'export function add(a: number, b: number) {\\n  return a + b\\n}\\n' > src/math.ts
git add -A && git commit -qm "initial commit"`,
    home.env,
  )
  return dir
}

async function engineSession(home: Home, taskId: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const { tabs } = api(home, ["get-task", "--task-id", taskId]) as { tabs: { sessionId?: string }[] }
    const id = tabs.find((tab) => tab.sessionId)?.sessionId
    if (id) return id
    await new Promise((done) => setTimeout(done, 250))
  }
  throw new Error(`session ${taskId} never got an engine session id to write a transcript for`)
}

async function writeChat(
  home: Home,
  sessionId: string,
  cwd: string,
  lines: readonly Line[],
  endedAgo: number,
): Promise<void> {
  const real = await realpath(cwd)
  const dir = join(home.home, ".claude", "projects", real.replace(/[^a-zA-Z0-9]/g, "-"))
  const start = Date.now() - (endedAgo + lines.at(-1)!.at) * 1000
  const records = lines.map((line, i) =>
    JSON.stringify({
      type: line.role,
      uuid: `${sessionId}-${i}`,
      sessionId,
      cwd: real,
      timestamp: new Date(start + line.at * 1000).toISOString(),
      message: {
        role: line.role,
        content: line.content,
        ...(line.role === "assistant"
          ? {
              id: `msg_${i}`,
              model: MODEL,
              usage: { input_tokens: 12, output_tokens: 240, cache_read_input_tokens: 20_000 + i * 700 },
            }
          : {}),
      },
    }),
  )
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, `${sessionId}.jsonl`), `${records.join("\n")}\n`)
}

export async function seedEmpty(root: string, roveDir: string): Promise<Seeded> {
  return keep({ home: await baseHome("empty", root, roveDir), ids: new Map() })
}

async function keep(seeded: Seeded): Promise<Seeded> {
  await writeFile(join(seeded.home.root, "ids.json"), JSON.stringify([...seeded.ids]))
  return seeded
}

export function keptHome(name: "empty" | "full", root: string, roveDir: string): Seeded | undefined {
  const path = join(root, "ids.json")
  if (!existsSync(path)) return undefined
  return {
    home: { name, root, home: join(root, "home"), env: homeEnv(root), roveDir },
    ids: new Map(JSON.parse(readFileSync(path, "utf8"))),
  }
}

export async function seedFull(root: string, roveDir: string): Promise<Seeded> {
  const home = await baseHome("full", root, roveDir)
  const ids = new Map<string, string>()
  try {
    const repos = {
      api: await repo(home, "acme-api"),
      web: await repo(home, "acme-web"),
      docs: await repo(home, "帮助中心"),
    }
    let n = 0
    for (const chat of CHATS) {
      const parent = chat.parent && ids.get(chat.parent)
      const engine = chat.engine ?? "claude"
      const made = api(home, [
        "add",
        "--repo",
        repos[chat.repo],
        ...(parent ? ["--parent", parent] : ["--no-parent"]),
        "--title",
        chat.title,
        "--worktree-name",
        `cmp-${n++}`,
        "--command",
        engine === "shell" ? join(home.home, ".stand-ins", "demo-output") : engine,
        ...(engine === "claude" ? ["--model", MODEL] : []),
        ...(chat.pinned ? ["--pin"] : []),
        "--start",
      ]) as { taskId: string }
      ids.set(chat.title, made.taskId)
      if (chat.lines)
        await writeChat(
          home,
          await engineSession(home, made.taskId),
          await worktree(home, made.taskId),
          chat.lines,
          chat.endedAgo ?? 60,
        )
    }
    sh(
      root,
      await worktree(home, ids.get("Page the audit log")!),
      `printf 'export function add(a: number, b: number): number {\\n  if (Number.isNaN(a)) return 0\\n  return a + b\\n}\\n' > src/math.ts
printf 'export const encode = (id: number) => id.toString(36)\\nexport const decode = (text: string) => Number.parseInt(text, 36)\\n' > src/cursor.ts`,
      home.env,
    )
    for (const bot of BOTS) {
      const made = api(home, [
        "bot-create",
        "--name",
        bot.name,
        "--id",
        bot.id,
        "--look",
        JSON.stringify(bot.look),
        "--prompt",
        bot.soul,
        "--no-hello",
      ]) as {
        taskId: string
        home: string
      }
      ids.set(bot.name, made.taskId)
      const lines = CHATS.find((chat) => chat.title === bot.chat)?.lines
      api(home, ["tab-revive", "--task-id", made.taskId, "--tab", "tab-1"])
      if (lines) await writeChat(home, await engineSession(home, made.taskId), made.home, lines, 300)
      if (bot.child)
        ids.set(
          bot.child,
          (
            api(home, [
              "add",
              "--repo",
              repos.api,
              "--parent",
              made.taskId,
              "--title",
              bot.child,
              "--command",
              "claude",
              "--start",
            ]) as { taskId: string }
          ).taskId,
        )
    }
    const split = ["tab-split", "--task-id", ids.get("Compare two builds")!, "--tab", "tab-1", "--action", "open"]
    api(home, [...split, "--direction", "right", "--leaf", "leaf-1"])
    api(home, [...split, "--direction", "down"])
    const viewed = ids.get("Port the CLI to Codex")!
    api(home, ["tab-new", "--task-id", ids.get("Watch the logs")!, "--kind", "viewport", "--view-task", viewed])
    const routine = (at: string, args: string[]) => api(home, ["routine-create", "--repo", at, ...args])
    routine(repos.api, [
      "--name",
      "Weekly dependency audit",
      "--schedule",
      "0 3 * * SUN",
      "--script",
      'echo "0 vulnerabilities found"',
    ])
    routine(repos.web, [
      "--name",
      "Lint on weekdays",
      "--schedule",
      "30 9 * * MON-FRI",
      "--script",
      'echo "src/app.tsx:12 unused import"; exit 1',
    ])
    routine(repos.api, [
      "--name",
      "每周更新日志",
      "--schedule",
      "0 10 * * FRI",
      "--prompt",
      "写这周的更新日志。\n只写用户看得到的改动。",
      "--vendor",
      "claude",
      "--disabled",
    ])
    const { automations } = api(home, ["routine-list"]) as { automations: { id: string; enabled: boolean }[] }
    for (const one of automations.filter((item) => item.enabled)) api(home, ["routine-run-now", "--id", one.id])
    const store = ids.get("Choose a session store")!
    api(home, [
      "gate-raise",
      "--task-id",
      store,
      "--tab",
      "tab-1",
      "--question",
      "Which store should sessions go in?",
      "--option",
      "redis=Redis",
      "--option",
      "postgres=Postgres, in the existing database",
      "--recommend",
      "postgres",
    ])
    rove(home, ["mod", "install", "kanban"])
    rove(home, ["mod", "install", "issues"])
    const issue = (title: string, body: string) =>
      (api(home, ["issue-create", "--repo", repos.api, "--title", title, "--body", body]) as { issues: { id: number }[] })
        .issues.at(-1)!.id
    issue("Retry failed webhooks", "Deliveries that time out are dropped.\n\n- back off exponentially\n- give up after **five** tries")
    issue("登录页在窄屏上错位", "宽度小于 `420px` 时按钮换行。")
    const linked = issue("Rate limiting on /auth", "Cap sign-in attempts per address.")
    api(home, ["issue-update", "--repo", repos.api, "--id", String(linked), "--task", ids.get("Choose a session store")!])
    const done = issue("Remove legacy v1 endpoints", "Nothing calls them since March.")
    api(home, ["issue-update", "--repo", repos.api, "--id", String(done), "--status", "done"])
    reportStates({ home, ids })
    return await keep({ home, ids })
  } catch (err) {
    stopHome(home)
    throw err
  }
}

export function reportStates({ home, ids }: Seeded): void {
  const ops = CHATS.filter((chat) => chat.state).map((chat) => ({
    verb: "engine-report",
    argv: [
      "--task-id",
      ids.get(chat.title),
      "--tab",
      "tab-1",
      "--kind",
      chat.state,
      ...(chat.detail ? ["--detail", JSON.stringify(chat.detail)] : []),
    ],
  }))
  const { failures } = api(home, ["batch", "--ops", JSON.stringify(ops)]) as { failures: number | unknown[] }
  if (typeof failures === "number" ? failures : failures.length)
    throw new Error(`could not report session states: ${JSON.stringify(failures)}`)
}

export const chatIds = ({ ids }: Seeded): string[] =>
  CHATS.filter((chat) => chat.engine !== "shell").map((chat) => ids.get(chat.title)!)

const BOTS = [
  {
    id: "scout",
    name: "Scout",
    look: { shape: "cloud", color: "#8b5cf6" },
    soul: "Watch the pull requests.",
    chat: "Page the audit log",
    child: "Review the open pull requests",
  },
  {
    id: "milo",
    name: "小满",
    look: { shape: "droplet", color: "#2fbfa0" },
    soul: "整理每天的会议纪要。",
    chat: "把登录页改成响应式布局",
    child: "",
  },
]

export function processesUnder(root: string): string[] {
  const rows = execFileSync("ps", ["-Axww", "-o", "pid=,command="], { encoding: "utf8" }).split("\n")
  return rows.filter((row) => row.includes(`${root}/`) && !row.includes("ps -Axww"))
}
