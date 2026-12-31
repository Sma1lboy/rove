import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { readTaskOutput } from "@sma1lboy/rove-api/cli/api/tabs/read-output.ts"
import {
  antigravityFold,
  parseAntigravityTranscript,
} from "@sma1lboy/rove-core/engine/adapters/antigravity-local/history.ts"
import {
  claudeFold,
  parseJsonl as claudeWhole,
} from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history-parse.ts"
import { codexFold, parseJsonl as codexWhole } from "@sma1lboy/rove-core/engine/adapters/codex-local/history-parse.ts"
import { type JsonlFold, readJsonlWindow } from "@sma1lboy/rove-core/engine/history/history-window.ts"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import { afterAll, describe, expect, it } from "vitest"

type Row = Readonly<Record<string, unknown>>
type Random = (below: number) => number
interface Engine {
  readonly fold: () => JsonlFold<never>
  readonly whole: (raw: string) => readonly Message[]
  readonly turn: (random: Random, next: () => number) => Row[]
}

const dir = mkdtempSync(path.join(tmpdir(), "rove-pieces-"))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const at = (n: number) => new Date(1_790_000_000_000 + n * 1000).toISOString()
const seeded = (seed: number): Random => {
  let x = seed * 2_654_435_761 + 1
  return (below) => {
    x = Math.imul(x ^ (x >>> 15), 2_246_822_519) + 1_013_904_223
    return ((x ^ (x >>> 13)) >>> 0) % below
  }
}

const planner = (n: number, content: string, ...commands: string[]): Row => ({
  type: "PLANNER_RESPONSE",
  created_at: at(n),
  content,
  tool_calls: commands.map((cmd) => ({ name: "run_command", args: { CommandLine: JSON.stringify(cmd) } })),
})
const generic = (n: number, cmd: string): Row => ({ type: "GENERIC", created_at: at(n), content: `output of ${cmd}` })
const antigravity: Engine = {
  fold: () => antigravityFold("s") as unknown as JsonlFold<never>,
  whole: (raw) => parseAntigravityTranscript(raw, "s"),
  turn: (random, next) => {
    const rows: Row[] = [{ type: "USER_INPUT", created_at: at(next()), content: `ask ${next()}` }]
    if (random(4) === 0) rows.unshift({ type: "SYSTEM_MESSAGE", created_at: at(next()), content: "a timer fired" })
    for (let left = random(30); left > 0; left--) {
      const commands = Array.from({ length: random(4) }, () => `cmd-${next()}`)
      rows.push(planner(next(), random(2) ? `thought ${next()}` : "", ...commands))
      rows.push(...commands.map((cmd) => generic(next(), cmd)))
    }
    return [...rows, planner(next(), `done ${next()}`)]
  },
}

const item = (n: number, payload: Row): Row => ({ timestamp: at(n), type: "response_item", payload })
const event = (n: number, payload: Row): Row => ({ timestamp: at(n), type: "event_msg", payload })
const spoken = (n: number, role: string, text: string) =>
  item(n, { type: "message", role, content: [{ type: role === "user" ? "input_text" : "output_text", text }] })
const codexCall = (n: number, id: string) =>
  item(n, { type: "function_call", call_id: id, name: "exec_command", arguments: JSON.stringify({ cmd: `run ${id}` }) })
const codexDone = (n: number, id: string) =>
  event(n, {
    type: "item_completed",
    item: {
      type: "CommandExecution",
      id,
      command: ["/bin/zsh", "-lc", `run ${id}`],
      status: "completed",
      exit_code: 0,
      aggregated_output: `output ${id}`,
    },
  })
const codexOutput = (n: number, id: string) =>
  item(n, { type: "function_call_output", call_id: id, output: `output ${id}` })
const codex: Engine = {
  fold: () => codexFold("s") as unknown as JsonlFold<never>,
  whole: (raw) => codexWhole(raw, "s"),
  turn: (random, next) => {
    const goal = random(4) === 0 ? { turn_attribution: { turn_trigger: "goal" } } : {}
    const rows = [event(next(), { type: "task_started", ...goal }), spoken(next(), "user", `ask ${next()}`)]
    for (let left = random(30); left > 0; left--) {
      const ids = Array.from({ length: random(4) }, () => `c${next()}`)
      rows.push(...ids.map((id) => codexCall(next(), id)))
      const ends = ids.flatMap((id) => {
        const kind = random(3)
        return [...(kind > 0 ? [codexDone(next(), id)] : []), ...(kind < 2 ? [codexOutput(next(), id)] : [])]
      })
      rows.push(...ends)
      if (random(2)) rows.push(spoken(next(), "assistant", `thought ${next()}`))
    }
    return [...rows, spoken(next(), "assistant", `done ${next()}`)]
  },
}

const claudeRow = (
  n: number,
  type: "user" | "assistant",
  parentUuid: string | null,
  content: Row[],
  more: Row = {},
) => ({
  type,
  uuid: `u${n}`,
  parentUuid,
  timestamp: at(n),
  message: { role: type, content },
  ...more,
})
const words = (text: string): Row[] => [{ type: "text", text }]
const claude: Engine = {
  fold: () => claudeFold("s") as unknown as JsonlFold<never>,
  whole: (raw) => claudeWhole(raw, "s"),
  turn: (random, next) => {
    let parent: string | null = null
    const rows: Row[] = []
    const add = (type: "user" | "assistant", content: Row[], more: Row = {}) => {
      const row = claudeRow(next(), type, parent, content, more)
      parent = row.uuid
      rows.push(row)
    }
    const aside = () => {
      const kept = parent
      add("user", words("[SUGGESTION MODE: Suggest what the user might naturally type next.]"))
      add("assistant", words(`hidden ${next()}`))
      parent = kept
    }
    const picture = random(3) === 0
    add("user", words(picture ? `[Image #1] ask ${next()}` : `ask ${next()}`))
    if (picture) add("user", words(`[Image: source: /h/.rove/attachments/a${next()}.png]`), { isMeta: true })
    for (let left = random(30); left > 0; left--) {
      const id = `t${next()}`
      if (random(2)) add("assistant", words(`thought ${next()}`))
      add("assistant", [{ type: "tool_use", id, name: "Bash", input: { command: `run ${id}` } }])
      add("user", [{ type: "tool_result", tool_use_id: id, content: `output ${id}` }])
    }
    add("assistant", words(`done ${next()}`))
    if (random(2)) aside()
    return rows
  },
}

const engines = { claude, codex, antigravity }
const line = (row: Row) => `${JSON.stringify(row)}\n`
const noise = (random: Random) =>
  line({ type: "progress", timestamp: at(0), padding: "x".repeat(random(6) ? random(4000) : random(60_000)) })

interface Reply {
  readonly history: { readonly messages: readonly (Message & { readonly index: number })[] }
  readonly cursor: string
  readonly olderCursor?: string | null
}

let files = 0
function open({ fold }: Engine) {
  const file = path.join(dir, `${++files}.jsonl`)
  writeFileSync(file, "")
  const reader = { readHistoryWindow: (_: string, range: never) => readJsonlWindow(file, fold(), range) } as never
  return {
    add: (text: string) => appendFileSync(file, text),
    raw: () => readFileSync(file, "utf8"),
    read: async (limit: number, cursor?: string | null) =>
      (await readTaskOutput(
        { taskId: "t", worktree: "/w", source: "history", tab: "1", limit, ...(cursor ? { cursor } : {}) },
        { history: reader, tabHistory: () => ({ reader, sessionId: "s" }), peekTerminal: async () => null },
      )) as unknown as Reply,
  }
}

const shown = (messages: readonly Message[]) =>
  messages.map(({ role, blocks, scheduled }) => ({ role, blocks, ...(scheduled ? { scheduled } : {}) }))
const joined = (held: ReadonlyMap<number, Message>) =>
  shown([...held].sort(([a], [b]) => a - b).map(([, message]) => message))

describe.each(Object.entries(engines))("%s, random conversations", (_, engine) => {
  it.each([1, 2, 3, 4, 5, 6])(
    "pages put together, and live reads put together, are the whole file (seed %i)",
    async (seed) => {
      const random = seeded(seed)
      let n = 0
      const next = () => ++n
      const log = open(engine)
      const turns = () => engine.turn(random, next).map((row) => (random(3) ? "" : noise(random)) + line(row))
      for (let i = 0; i < 40; i++) log.add(turns().join(""))
      const limit = 5 + random(46)

      const back = new Map<number, Message>()
      let page = await log.read(limit)
      let cursor = page.cursor
      for (;;) {
        for (const message of page.history.messages) {
          expect(back.has(message.index)).toBe(false)
          back.set(message.index, message)
        }
        if (!page.olderCursor) break
        page = await log.read(limit, page.olderCursor)
      }
      expect(joined(back)).toEqual(shown(engine.whole(log.raw())))

      for (const rows = Array.from({ length: 4 }, turns).flat(); rows.length > 0; ) {
        log.add(rows.splice(0, 1 + random(4)).join(""))
        const more = await log.read(limit, cursor)
        cursor = more.cursor
        for (const message of more.history.messages) back.set(message.index, message)
      }
      expect(joined(back)).toEqual(shown(engine.whole(log.raw())))
    },
  )
})

describe("a page left open while the engine writes", () => {
  async function watched(engine: Engine, ...steps: Row[][]) {
    const log = open(engine)
    const held = new Map<number, Message>()
    let cursor: string | null = null
    for (const rows of steps) {
      log.add(rows.map(line).join(""))
      const page = await log.read(50, cursor)
      cursor = page.cursor
      for (const message of page.history.messages) held.set(message.index, message)
    }
    return joined(held)
  }
  const blocks = (messages: readonly Pick<Message, "blocks">[]) => messages.flatMap((message) => message.blocks)
  const texts = (messages: readonly Pick<Message, "blocks">[]) =>
    blocks(messages).map((block) => (block.type === "text" ? block.text : block.type))

  it("shows the output of an Antigravity command that ends after its call was read", async () => {
    const ask = { type: "USER_INPUT", created_at: at(0), content: "go" }
    const seen = blocks(await watched(antigravity, [ask, planner(1, "", "ls")], [generic(2, "ls")]))
    const call = seen.find((block) => block.type === "tool_call")
    expect(seen.at(-1)).toMatchObject({ type: "tool_result", callId: call?.callId, output: "output of ls" })
  })

  it("shows a running Codex command once when it ends", async () => {
    const seen = await watched(
      codex,
      [spoken(0, "user", "run it"), codexCall(1, "a")],
      [codexDone(2, "a"), codexOutput(2, "a")],
    )
    expect(blocks(seen).filter((block) => block.type === "tool_call")).toHaveLength(1)
    expect(blocks(seen).filter((block) => block.type === "tool_result")).toMatchObject([{ output: "output a" }])
  })

  it("keeps the suggestion Claude thinks up for the person out of the chat", async () => {
    const seen = await watched(
      claude,
      [claudeRow(0, "user", null, words("Write a poem.")), claudeRow(1, "assistant", "u0", words("Rain, rain."))],
      [claudeRow(2, "user", "u1", words("[SUGGESTION MODE: Suggest what the user might naturally type next.]"))],
      [claudeRow(3, "assistant", "u2", words("Now one about mountains."))],
    )
    expect(texts(seen)).toEqual(["Write a poem.", "Rain, rain."])
  })

  it("adds a picture to the Claude message it came with", async () => {
    const picture = words("[Image: source: /h/.rove/attachments/a.png]")
    const seen = await watched(
      claude,
      [claudeRow(0, "user", null, words("[Image #1] what is wrong?"))],
      [claudeRow(1, "user", "u0", picture, { isMeta: true })],
    )
    expect(seen).toHaveLength(1)
    expect(texts(seen)).toEqual(["[Image #1] what is wrong?", "image"])
  })
})
