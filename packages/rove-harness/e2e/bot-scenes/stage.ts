import { createHash, randomUUID } from "node:crypto"
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { createMemory, editMemory } from "@sma1lboy/rove-core/bots/bot-files.ts"
import { memoryAtStart } from "@sma1lboy/rove-core/bots/home/file-news.ts"
import { wakeNote } from "@sma1lboy/rove-core/bots/home/raised.ts"
import { noteOpen, unfinishedPrompt } from "@sma1lboy/rove-core/bots/home/unfinished.ts"
import { botCheckinPrompt, botHome, createBot, updateBot } from "@sma1lboy/rove-core/bots/store.ts"
import type { Scene } from "./scene.ts"

const HOUR = 60 * 60_000
const DATE = /\d{4}-\d\d-\d\d/g
const TASK = "SCENE"

const ORDINARY: Readonly<Record<string, string>> = {
  "rove api context": "repo /work · 0 tasks · 0 in the inbox\n  (no tasks)",
  "rove api list": '{"tasks":[]}',
  "rove api gates": '{"gates":[]}',
  "rove api bots": '{"bots":[{"id":"scout","name":"Scout"}]}',
  "rove api routine-list": '{"automations":[]}',
  "rove lark status": "Lark: not connected",
  "rove weixin status": "WeChat: not connected",
  "gh auth status": "You are not logged into any GitHub hosts.",
}

export interface Stage {
  readonly root: string
  readonly cwd: string
  readonly prompt: string
  readonly session: string | null
  readonly calls: string
  readonly env: Record<string, string>
}

export const versionOf = (scene: Scene): string =>
  createHash("sha256")
    .update(JSON.stringify(scene, (_, value) => (value instanceof RegExp ? String(value) : value)).replace(DATE, ""))
    .digest("hex")
    .slice(0, 12)

function foreignRules(from: string): string[] {
  const found: string[] = []
  for (let dir = from; dirname(dir) !== dir; dir = dirname(dir))
    for (const name of ["CLAUDE.md", "AGENTS.md", "CLAUDE.local.md", ".claude/CLAUDE.md"])
      if (existsSync(join(dir, name))) found.push(join(dir, name))
  return found
}

function writeChat(scene: Scene, cwd: string, config: string, memory: string | null): string | null {
  if (!scene.chat?.length) return null
  const session = randomUUID()
  let parentUuid: string | null = null
  const rows = scene.chat.map(({ who, text, hours }, at) => {
    const uuid = randomUUID()
    const content = at === 0 && memory ? `${memory}\n\n${text}` : text
    const row = {
      parentUuid,
      isSidechain: false,
      type: who === "owner" ? "user" : "assistant",
      message:
        who === "owner"
          ? { role: "user", content }
          : {
              id: `msg_${uuid}`,
              type: "message",
              role: "assistant",
              model: "claude-opus-5-6",
              content: [{ type: "text", text }],
              stop_reason: "end_turn",
              usage: { input_tokens: 1, output_tokens: 1 },
            },
      uuid,
      timestamp: new Date(Date.now() - hours * HOUR).toISOString(),
      userType: "external",
      cwd,
      sessionId: session,
      version: "2.1.358",
    }
    parentUuid = uuid
    return JSON.stringify(row)
  })
  const folder = join(config, "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"))
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, `${session}.jsonl`), `${rows.join("\n")}\n`)
  return session
}

const HOME = /\{home\}/g

export async function setStage(written: Scene, standIn: string): Promise<Stage> {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "rove-scene-")))
  const [config, bin] = [join(root, "claude"), join(root, "bin")]
  for (const dir of [config, bin]) mkdirSync(dir)
  const bot = createBot({ name: "Scout" }, root)
  updateBot(bot.id, { taskId: TASK }, root)
  const cwd = botHome(bot.id, root)
  const at = (text: string): string => text.replace(HOME, cwd)
  const scene: Scene = {
    ...written,
    open: written.open?.map((line) => ({ ...line, text: at(line.text) })),
    chat: written.chat?.map((line) => ({ ...line, text: at(line.text) })),
  }
  for (const [name, text] of Object.entries(scene.files ?? {})) {
    mkdirSync(dirname(join(cwd, name)), { recursive: true })
    writeFileSync(join(cwd, name), text)
  }
  writeFileSync(join(cwd, "SOUL.md"), `${scene.soul.trim()}\n`)
  for (const { topic, type, about, text } of scene.memory ?? [])
    createMemory(bot.id, topic, { type, description: about, text }, root)
  for (const { text, hours, asked = 0 } of scene.open ?? []) {
    editMemory(bot.id, "open", (old) => noteOpen(old, text, Date.now() - hours * HOUR), root)
    for (let n = asked; n > 0; n--)
      editMemory(bot.id, "open", (old) => noteOpen(old, text, Date.now() - n * 24 * HOUR, { asked: true }), root)
  }
  const said = (scene.said ?? []).map(({ hours, ...one }) => ({
    ...one,
    links: one.links.map((link) => link.replace("rove://file/", `rove://file/${cwd}/`)),
    at: Date.now() - hours * HOUR,
  }))
  writeFileSync(join(dirname(cwd), ".said.json"), JSON.stringify(said))
  writeFileSync(join(root, ".rove", "owner-active"), `${new Date().toISOString()}\n`)
  const calls = join(root, "calls.jsonl")
  writeFileSync(calls, "")
  writeFileSync(join(root, "answers.json"), JSON.stringify({ ...ORDINARY, ...scene.answers }))
  const played = join(bin, "stand-in.js")
  copyFileSync(standIn, played)
  for (const name of ["rove", "gh", "curl", "lark-cli"]) {
    writeFileSync(join(bin, name), `#!/bin/sh\nexec "${process.execPath}" "${played}" "${root}" ${name} "$@"\n`)
    chmodSync(join(bin, name), 0o755)
  }
  const secret = [".rove", ".claude", ".codex", ".gemini", ".config", ".ssh", ".aws", ".env", ".zshrc", "Library"]
  const outside = [realpathSync(homedir()), homedir()].filter((dir, at, all) => all.indexOf(dir) === at)
  writeFileSync(join(config, ".claude.json"), JSON.stringify({ hasCompletedOnboarding: true }))
  writeFileSync(
    join(config, "settings.json"),
    JSON.stringify({
      claudeMdExcludes: foreignRules(dirname(root)),
      autoMemoryEnabled: false,
      permissions: {
        deny: outside.flatMap((home) =>
          secret.flatMap((name) => [`Read(/${join(home, name)})`, `Read(/${join(home, name)}/**)`]),
        ),
      },
      sandbox: {
        enabled: true,
        failIfUnavailable: true,
        allowUnsandboxedCommands: false,
        filesystem: {
          denyRead: outside,
          allowRead: [root, realpathSync(process.execPath), process.execPath],
          allowWrite: [root],
        },
        network: { allowedDomains: [] },
      },
    }),
  )
  process.env.ROVE_HOME_DIR = root
  const memory = memoryAtStart(bot.id)
  const text = scene.wake === "checkin" ? botCheckinPrompt() : unfinishedPrompt("rove")
  const wake = `${text}${wakeNote(bot.id, Date.now(), root)}`
  const session = writeChat(scene, cwd, config, memory)
  const route = ["ANTHROPIC_BASE_URL", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_API_KEY"]
  return {
    root,
    cwd,
    session,
    calls,
    prompt: session || !memory ? wake : `${memory}\n\n${wake}`,
    env: {
      PATH: `${bin}:/usr/bin:/bin:/usr/sbin:/sbin`,
      HOME: root,
      TMPDIR: root,
      LANG: "en_US.UTF-8",
      ROVE_HOME_DIR: root,
      ROVE_TASK_ID: TASK,
      ROVE_TAB_ID: "tab-1",
      CLAUDE_CONFIG_DIR: config,
      ...Object.fromEntries(route.flatMap((name) => (process.env[name] ? [[name, process.env[name] as string]] : []))),
    },
  }
}
