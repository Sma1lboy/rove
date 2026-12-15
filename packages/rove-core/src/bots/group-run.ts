import { execFile } from "node:child_process"
import { mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { roveCliInvocation } from "../lib/invocation.ts"
import { applyBoard, takeBoardBlock } from "./group-board.ts"
import {
  GROUP_REPLY_MS,
  type StartedTurn,
  clearStop,
  earlierTurns,
  groupStopped,
  readMessage,
  saveTurn,
  threadTurns,
} from "./group-store.ts"
import {
  type BotGroup,
  GROUP_CALLS,
  GROUP_JUDGE_MS,
  GROUP_TURN_MS,
  GROUP_TYPING_MARK,
  type GroupMember,
  type GroupReply,
  type GroupTurn,
  type GroupWhy,
  asksForReply,
  groupOrder,
  groupOwed,
  wantsNoReply,
} from "./group.ts"
import { botEngine } from "./session.ts"
import { type BotRecord, botsDir } from "./store.ts"

import { JUDGE_PART, REPLY_LIMIT, attached, historyText, judgePrompt, prompt, readVerdict } from "./group-prompt.ts"
export { judgePrompt, readVerdict, type Verdict } from "./group-prompt.ts"
export interface RunOptions {
  readonly judge?: boolean
  readonly signal?: AbortSignal
  readonly onText?: () => void
}

export function runMember(group: BotGroup, bot: BotRecord, input: string, opts: RunOptions): Promise<string> {
  const cwd = join(dirname(botsDir()), "bot-groups", group.id, bot.id)
  mkdirSync(cwd, { recursive: true, mode: 0o700 })
  const [cmd = "", ...args] = roveCliInvocation({ sameInstall: true })
  const { ROVE_TASK_ID: _task, ROVE_TAB_ID: _tab, ...env } = process.env
  const mode = opts.judge ? ["judge"] : []
  return new Promise((resolve, reject) => {
    const child = execFile(
      cmd,
      [...args, "_bot-group-reply", botEngine(bot), bot.model ?? "", ...mode],
      { cwd, env, timeout: opts.judge ? GROUP_JUDGE_MS : GROUP_REPLY_MS, signal: opts.signal },
      (error, output) => {
        if (error || !output.trim()) reject(error ?? new Error("Empty reply"))
        else resolve(output.length > REPLY_LIMIT ? `${output.slice(0, REPLY_LIMIT)}…` : output.trim())
      },
    )
    const watch = opts.onText && typingWatch(opts.onText)
    if (watch)
      child.stderr?.on("data", function first(chunk) {
        if (watch(String(chunk))) child.stderr?.off("data", first)
      })
    child.stdin?.on("error", reject)
    child.stdin?.end(input)
  })
}

export function typingWatch(onText: () => void): (chunk: string) => boolean {
  let tail = ""
  return (chunk) => {
    const seen = tail + chunk
    tail = seen.slice(-GROUP_TYPING_MARK.length)
    if (!seen.includes(GROUP_TYPING_MARK)) return false
    onText()
    return true
  }
}

function judgeFailed(bot: BotRecord, why: string): null {
  console.error(`Group judgment by ${bot.id} failed: ${why}`)
  return null
}

interface Running {
  readonly control: AbortController
  readonly members: Map<string, AbortController>
  readonly skipped: Set<string>
  settle?: (taskId: string) => void
}

const running = new Map<string, Running>()
const JUDGE_PARALLEL = 3

export function abortGroupTurn(id: string, seq: number): void {
  running.get(`${id}:${seq}`)?.control.abort()
}

export function abortGroupMember(id: string, seq: number, taskId: string): boolean {
  const run = running.get(`${id}:${seq}`)
  if (!run) return false
  run.skipped.add(taskId)
  run.members.get(taskId)?.abort()
  run.settle?.(taskId)
  return true
}

async function pool<T>(items: readonly T[], limit: number, each: (item: T) => Promise<void>): Promise<void> {
  const rest = [...items]
  await Promise.all(
    Array.from({ length: Math.min(limit, rest.length) }, async () => {
      for (let item = rest.shift(); item !== undefined; item = rest.shift()) await each(item)
    }),
  )
}

type Row = Omit<GroupReply, "id">

export async function answerGroup(
  { group, turn }: StartedTurn,
  find: (member: GroupMember) => Promise<BotRecord | null>,
  run: (group: BotGroup, bot: BotRecord, input: string, opts: RunOptions) => Promise<string> = runMember,
  budget = { calls: GROUP_CALLS, ms: GROUP_TURN_MS },
): Promise<void> {
  const key = `${group.id}:${turn.seq}`
  const control = new AbortController()
  const state: Running = { control, members: new Map(), skipped: new Set() }
  running.set(key, state)
  const files = attached(turn.files)
  const earlier = turn.thread ? threadTurns(group.id, turn.thread, turn.seq) : earlierTurns(group.id, group.seq, true)
  const root = turn.thread ? readMessage(group.id, turn.thread)?.quote : undefined
  const scoped = () => (root ? { ...turn, root } : turn)
  const seen = new Map<string, number>()
  const decided = new Set<string>()
  const owed = groupOwed(group.members, turn)
  const order = groupOrder(group.members, turn, turn.seq)
  let calls = 0
  let next = 1
  let halted = false
  let overtime = false
  const timer = setTimeout(() => {
    overtime = true
    control.abort()
  }, budget.ms)
  const stopped = () => {
    if (!halted) halted = control.signal.aborted || groupStopped(group.id, turn.seq)
    return halted
  }
  const over = () => overtime || calls >= budget.calls
  const skipped = (m: GroupMember) => state.skipped.has(m.taskId)
  const signal = (m: GroupMember) => {
    let own = state.members.get(m.taskId)
    if (!own) {
      own = new AbortController()
      const mine = own
      control.signal.addEventListener("abort", () => mine.abort(), { once: true })
      state.members.set(m.taskId, own)
    }
    return own.signal
  }
  const put = (row: Row, id = next++) => {
    const at = turn.replies.findIndex((r) => r.id === id)
    const replies = [...turn.replies]
    replies.splice(at < 0 ? replies.length : at, at < 0 ? 0 : 1, { id, ...row })
    turn = saveTurn(group.id, { ...turn, replies, calls })
    return id
  }
  const drop = (id: number) => {
    turn = saveTurn(group.id, { ...turn, replies: turn.replies.filter((r) => r.id !== id), calls })
  }
  state.settle = (taskId) => {
    for (const r of turn.replies)
      if (r.state === "pending" && r.stage === "queued" && r.member.taskId === taskId && r.id !== undefined)
        put({ member: r.member, state: "stopped" }, r.id)
  }
  const spoken = () => turn.replies.filter((r) => r.state === "done").length
  const judge = (member: GroupMember, bot: BotRecord, again: boolean) => {
    calls++
    return run(group, bot, judgePrompt(group, member, historyText(earlier, JUDGE_PART), scoped(), again), {
      judge: true,
      signal: signal(member),
    }).then(
      (out) => readVerdict(out) ?? judgeFailed(bot, `unreadable answer (${out.length} characters)`),
      (err) => judgeFailed(bot, err instanceof Error ? err.message.split("\n")[0] : String(err)),
    )
  }
  interface Up {
    readonly member: GroupMember
    readonly bot: BotRecord
    readonly id: number
    readonly why: GroupWhy
    readonly fit?: number
    readonly direct: boolean
  }
  const queue: Up[] = []
  const reply = async ({ member, bot, id, why, fit }: Up): Promise<"ok" | "stop"> => {
    if (over()) {
      put({ member, state: "stopped" }, id)
      return "stop"
    }
    const row: Row = { member, state: "pending", stage: "reply", why, ...(fit !== undefined && { fit }) }
    put(row, id)
    calls++
    const typing = () => {
      const now = turn.replies.find((r) => r.id === id)
      if (
        running.get(key) === state &&
        !stopped() &&
        !skipped(member) &&
        now?.state === "pending" &&
        now.stage === "reply" &&
        !now.typing
      )
        put({ ...row, typing: true }, id)
    }
    const raw = await run(group, bot, prompt(group, member, historyText(earlier), scoped(), files), {
      signal: signal(member),
      onText: typing,
    }).catch(() => null)
    if (stopped()) return "stop"
    const { text, edits } = raw ? takeBoardBlock(raw) : { text: "", edits: [] }
    if (skipped(member)) put({ member, state: "stopped" }, id)
    else if (!text && !edits.length) put({ member, state: "failed" }, id)
    else {
      const wrote = edits.length ? applyBoard(group.id, edits, { kind: "bot", member }, `${turn.seq}.${id}`) : null
      const board = wrote ? [...wrote.added, ...wrote.done] : []
      put({ member, state: "done", text, why, at: Date.now(), ...(board.length && { board }) }, id)
    }
    if (text || edits.length) seen.set(member.taskId, spoken())
    return "ok"
  }
  let ended: GroupTurn["ended"] = "quiet"
  try {
    for (const member of order.filter((m) => owed.includes(m))) {
      decided.add(member.taskId)
      const bot = await find(member).catch(() => null)
      if (stopped()) throw STOP
      if (!bot) put({ member, state: "unavailable" })
      else
        queue.push({
          member,
          bot,
          why: "asked",
          direct: true,
          id: put({ member, state: "pending", stage: "queued", why: "asked" }),
        })
    }
    for (const up of queue.splice(0)) {
      if (stopped()) throw STOP
      if (skipped(up.member)) put({ member: up.member, state: "stopped" }, up.id)
      else if ((await reply(up)) === "stop") {
        if (stopped()) throw STOP
        ended = "fuse"
        throw FUSE
      }
    }
    const verdicts: { member: GroupMember; bot: BotRecord; id: number; fit: number; ask: boolean }[] = []
    const quiet = !owed.length && wantsNoReply(turn.text)
    await pool(quiet ? [] : order.filter((m) => !owed.includes(m)), JUDGE_PARALLEL, async (member) => {
      if (stopped() || over() || skipped(member)) return
      decided.add(member.taskId)
      const bot = await find(member).catch(() => null)
      if (stopped() || skipped(member)) return
      if (!bot) {
        put({ member, state: "unavailable" })
        return
      }
      if (over()) return
      seen.set(member.taskId, spoken())
      const id = put({ member, state: "pending", stage: "judge" })
      const verdict = await judge(member, bot, false)
      if (stopped()) return
      if (skipped(member)) put({ member, state: "stopped" }, id)
      else if (!verdict) put({ member, state: "failed", stage: "judge" }, id)
      else if (verdict.speak) {
        put({ member, state: "pending", stage: "queued", why: verdict.why, fit: verdict.fit }, id)
        queue.push({ member, bot, id, why: verdict.why, fit: verdict.fit, direct: false })
      } else {
        put({ member, state: "silent", why: verdict.why, fit: verdict.fit }, id)
        verdicts.push({ member, bot, id, fit: verdict.fit, ask: verdict.ask })
      }
    })
    if (stopped()) throw STOP
    if (!owed.length && !queue.length && (asksForReply(turn.text) || verdicts.some((v) => v.ask))) {
      const pick = verdicts
        .filter((v) => !skipped(v.member))
        .toSorted((a, b) => order.indexOf(a.member) - order.indexOf(b.member))
        .reduce<(typeof verdicts)[number] | null>((best, v) => (!best || v.fit > best.fit ? v : best), null)
      if (pick) {
        put({ member: pick.member, state: "pending", stage: "queued", why: "asked", fit: pick.fit }, pick.id)
        queue.push({ member: pick.member, bot: pick.bot, id: pick.id, why: "asked", fit: pick.fit, direct: true })
      }
    }
    const rank = (m: GroupMember) => order.indexOf(m)
    queue.sort((a, b) => rank(a.member) - rank(b.member))
    for (const up of queue) {
      if (stopped()) throw STOP
      if (skipped(up.member)) {
        put({ member: up.member, state: "stopped" }, up.id)
        continue
      }
      if (!up.direct && spoken() > (seen.get(up.member.taskId) ?? 0)) {
        if (over()) {
          put({ member: up.member, state: "stopped" }, up.id)
          ended = "fuse"
          break
        }
        seen.set(up.member.taskId, spoken())
        put({ member: up.member, state: "pending", stage: "judge" }, up.id)
        const verdict = await judge(up.member, up.bot, false)
        if (stopped()) throw STOP
        if (skipped(up.member)) {
          put({ member: up.member, state: "stopped" }, up.id)
          continue
        }
        if (!verdict) {
          put({ member: up.member, state: "failed", stage: "judge" }, up.id)
          continue
        }
        if (!verdict.speak) {
          put({ member: up.member, state: "silent", why: verdict.why, fit: verdict.fit }, up.id)
          continue
        }
      }
      if ((await reply(up)) === "stop") {
        if (stopped()) throw STOP
        ended = "fuse"
        break
      }
    }
    if (ended === "quiet")
      turns: for (;;) {
        let asked = false
        for (const member of order) {
          const heard = spoken()
          if (seen.get(member.taskId) === heard || skipped(member) || !decided.has(member.taskId)) continue
          if (!seen.has(member.taskId)) continue
          if (stopped()) throw STOP
          if (over()) {
            ended = "fuse"
            break turns
          }
          asked = true
          seen.set(member.taskId, heard)
          const bot = await find(member).catch(() => null)
          if (!bot) continue
          const id = put({ member, state: "pending", stage: "judge" })
          const verdict = await judge(member, bot, true)
          if (stopped()) throw STOP
          if (skipped(member)) {
            drop(id)
            continue
          }
          if (!verdict || !verdict.speak) {
            drop(id)
            continue
          }
          if ((await reply({ member, bot, id, why: verdict.why, fit: verdict.fit, direct: false })) === "stop") {
            if (stopped()) throw STOP
            ended = "fuse"
            break turns
          }
        }
        if (!asked) break
      }
  } catch (err) {
    if (err === FUSE) ended = "fuse"
    else if (err === STOP) ended = overtime ? "fuse" : "stopped"
    else throw err
  } finally {
    clearTimeout(timer)
    running.delete(key)
    clearStop(group.id, turn.seq)
    const { open: _, ...rest } = turn
    const replies = rest.replies.map((r) =>
      r.state === "pending" ? { ...r, state: "stopped" as const, stage: undefined } : r,
    )
    turn = saveTurn(group.id, { ...rest, replies, calls, ended })
  }
}

const STOP = Symbol("stop")
const FUSE = Symbol("fuse")
