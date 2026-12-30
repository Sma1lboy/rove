import { writeFileSync } from "node:fs"
import { createInterface } from "node:readline"
import { setRoveEnv } from "@sma1lboy/rove-daemon/compat-env.ts"
import { textFrames } from "../../bots/group-stream.ts"
import { GROUP_ASK_MARK } from "../../bots/group.ts"
import { botEngineFlags } from "../../bots/session.ts"
import { botHome, getBot } from "../../bots/store.ts"
import { keepReactions } from "../../cards/react.ts"
import { ASKS_FIRST } from "../adapters/codex-local/headless.ts"
import { MAGPIE_ENGINE } from "../core/magpie.ts"
import { engineEntry } from "../core/registry.ts"
import { headlessModePath, restoreKeptMode } from "./kept-mode.ts"
import type { HeadlessAsk, HeadlessHost } from "./live.ts"

const ignore = () => {}

const JUDGE: Record<string, readonly string[]> = {
  claude: ["--judge", "--effort", "low"],
  [MAGPIE_ENGINE]: ["--judge"],
  codex: ["--group", "-c", 'model_reasoning_effort="low"'],
}
const GROUP = ["--group"]
const REPLY: Record<string, readonly string[]> = { codex: [ASKS_FIRST] }
const FRAME_MS = 120

export const groupEngineArgs = (engine: string, model: string | undefined, mode: string | undefined): string[] => [
  ...(mode === "judge" ? (JUDGE[engine] ?? GROUP) : [...botEngineFlags(engine), ...(REPLY[engine] ?? [])]),
  ...(model ? ["--model", model] : []),
]

export interface GroupAnswer {
  readonly id: string
  readonly key: string
}

export const askFrame = (card: HeadlessAsk): string =>
  `${GROUP_ASK_MARK}${Buffer.from(JSON.stringify(card)).toString("base64")}\n`
export const askClosedFrame = (id: string): string => `${GROUP_ASK_MARK}-${Buffer.from(id).toString("base64")}\n`

function stdinLines(): {
  first: Promise<string>
  answers: (onAnswer: (a: GroupAnswer) => void) => void
  closed: Promise<void>
} {
  const lines = createInterface({ input: process.stdin })
  const first = Promise.withResolvers<string>()
  const closed = Promise.withResolvers<void>()
  let listener: ((a: GroupAnswer) => void) | null = null
  let got = false
  lines.on("line", (line) => {
    if (!got) {
      got = true
      first.resolve(Buffer.from(line, "base64").toString())
      return
    }
    try {
      const a = JSON.parse(line) as GroupAnswer
      if (typeof a.id === "string" && typeof a.key === "string") listener?.(a)
    } catch {}
  })
  lines.on("close", () => {
    if (!got) first.resolve("")
    closed.resolve()
  })
  const answers = (on: (a: GroupAnswer) => void) => {
    listener = on
  }
  return { first: first.promise, answers, closed: closed.promise }
}

export async function runGroupReply([engine = "", model, mode, botId = ""]: string[]): Promise<void> {
  setRoveEnv("HEADLESS", "1")
  const entry = engineEntry(engine)
  const headless = entry.headless
  if (!headless) throw new Error("No headless engine")
  const judge = mode === "judge"
  const input = stdinLines()
  const prompt = await input.first
  let reply = ""
  let shown = ""
  let sent = 0
  let asked = 0
  let open: { card: HeadlessAsk; done: (key: string) => void } | null = null
  const waiting: { card: HeadlessAsk; done: (key: string) => void }[] = []
  const showNext = () => {
    const next = open ? undefined : waiting.shift()
    if (!next) return
    open = { card: { ...next.card, id: `${++asked}:${next.card.id}` }, done: next.done }
    writeFileSync(2, askFrame(open.card))
  }
  const frames = textFrames((frame) => writeFileSync(2, frame))
  const result = Promise.withResolvers<string>()
  input.answers((a) => {
    if (!open || a.id !== open.card.id || (a.key !== "deny" && !open.card.options.some((o) => o.key === a.key))) return
    const { card, done } = open
    open = null
    writeFileSync(2, askClosedFrame(card.id))
    done(a.key)
    showNext()
  })
  void input.closed.then(() => {
    for (const ask of [...(open ? [open] : []), ...waiting.splice(0)]) ask.done("deny")
    open = null
  })
  const host: HeadlessHost = {
    cwd: process.cwd(),
    say: ignore,
    note: ignore,
    stream: (delta) => {
      if (judge) return
      shown += delta
      if (!shown.trim() || Date.now() - sent < FRAME_MS) return
      sent = Date.now()
      frames.show(shown)
    },
    settle: (text) => {
      if (text.trim()) reply = keepReactions(reply, text.trim())
      shown = keepReactions(reply, "")
      frames.restart()
    },
    tool: ignore,
    output: ignore,
    moved: ignore,
    plan: ignore,
    compacting: ignore,
    compacted: ignore,
    update: ignore,
    read: ignore,
    unread: ignore,
    turnStart: ignore,
    turnEnd: (error) => (error || !reply ? result.reject(new Error(error || "Empty reply")) : result.resolve(reply)),
    ask: (card) => {
      if (judge) return Promise.resolve("deny")
      return new Promise((done) => {
        waiting.push({ card, done })
        showNext()
      })
    },
    keep: ignore,
    session: ignore,
  }
  const run = await headless.load()
  const session = await run(groupEngineArgs(engine, model, mode), host)
  process.once("SIGTERM", () => {
    session.close()
    process.exit(1)
  })
  try {
    if (!judge) {
      const bot = getBot(botId)
      if (!bot?.taskId) throw new Error("A group reply needs its bot")
      const say = (text: string) => writeFileSync(2, text)
      await restoreKeptMode(
        headlessModePath(bot.taskId, "tab-1"),
        botHome(bot.id),
        session,
        headless.modes,
        entry.displayName,
        say,
      )
    }
    session.send(prompt)
    const text = await Promise.race([
      result.promise,
      session.done.then(() => {
        throw new Error("Engine exited")
      }),
    ])
    writeFileSync(1, text)
  } finally {
    session.close()
  }
  process.exit(0)
}
