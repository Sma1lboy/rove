import { execFile } from "node:child_process"
import { mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { roveCliInvocation } from "../lib/invocation.ts"
import { applyBoard, takeBoardBlock } from "./group-board.ts"
import { settleOffer } from "./group-offer.ts"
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
  GROUP_LIMIT,
  GROUP_PASS,
  GROUP_TEXT_MARK,
  GROUP_TURN_MS,
  type GroupMember,
  type GroupOffer,
  type GroupReply,
  type GroupTurn,
  type GroupWhy,
  asksForReply,
  groupOrder,
  groupOwed,
  quietPost,
  wantsBoard,
} from "./group.ts"
import { botEngine } from "./session.ts"
import { type BotRecord, botsDir } from "./store.ts"

import { JUDGE_PART, REPLY_LIMIT, attached, historyText, judgePrompt, prompt, readVerdict } from "./group-prompt.ts"
export { judgePrompt, readVerdict, type Verdict } from "./group-prompt.ts"
export interface RunOptions {
  readonly judge?: boolean
  readonly signal?: AbortSignal
  readonly onText?: (soFar: string) => void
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
    const watch = opts.onText && textWatch(opts.onText)
    if (watch) child.stderr?.on("data", (chunk) => watch(String(chunk)))
    child.stdin?.on("error", reject)
    child.stdin?.end(input)
  })
}

export function textWatch(onText: (soFar: string) => void): (chunk: string) => void {
  let rest = ""
  return (chunk) => {
    const lines = (rest + chunk).split("\n")
    rest = lines.pop() ?? ""
    const frame = lines.findLast((line) => line.includes(GROUP_TEXT_MARK))
    if (frame === undefined) return
    const text = Buffer.from(frame.slice(frame.indexOf(GROUP_TEXT_MARK) + GROUP_TEXT_MARK.length), "base64").toString()
    if (text.trim()) onText(text)
  }
}

const PASSED = new RegExp(`^\\W*${GROUP_PASS}\\W*$`, "i")

export function preview(soFar: string): string {
  const text = soFar.replace(/\n?```board[\s\S]*$/, "").trim()
  return GROUP_PASS.startsWith(text.toUpperCase()) || PASSED.test(text) ? "" : text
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
const SHOW_MS = 150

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
const HISTORY_TURNS = 60

const names = (text: string, m: GroupMember) =>
  [m.name, `@${m.handle}`].some((name) => {
    const word = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    return new RegExp(`(?<![A-Za-z0-9_-])${word}(?![A-Za-z0-9_-])`, "i").test(text)
  })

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
  const earlier = turn.thread
    ? threadTurns(group.id, turn.thread, turn.seq, HISTORY_TURNS)
    : earlierTurns(group.id, group.seq, true, HISTORY_TURNS)
  const took = settleOffer(group.id, turn, earlier)
  if (took) {
    running.delete(key)
    const { open: _, ...rest } = turn
    saveTurn(group.id, { ...rest, took, ended: "quiet" })
    return
  }
  const root = turn.thread ? readMessage(group.id, turn.thread)?.quote : undefined
  const scoped = () => (root ? { ...turn, root } : turn)
  const order = groupOrder(group.members, turn, turn.seq)
  const owed = groupOwed(group.members, turn)
  const rank = (m: GroupMember) => order.indexOf(m)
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
  const spoke = new Set<number>()
  const put = (row: Row, id = next++) => {
    const at = turn.replies.findIndex((r) => r.id === id)
    const replies = [...turn.replies]
    const first = !spoke.has(id) && !!(row.partial || row.text)
    const last = replies.findLastIndex((r) => r.id !== undefined && spoke.has(r.id))
    if (first) spoke.add(id)
    if (first && at >= 0 && last >= 0 && at !== last + 1) {
      replies.splice(at, 1)
      replies.splice(at < last ? last : last + 1, 0, { id, ...row })
    } else replies.splice(at < 0 ? replies.length : at, at < 0 ? 0 : 1, { id, ...row })
    turn = saveTurn(group.id, { ...turn, replies, calls })
    return id
  }
  const drop = (id: number) => {
    turn = saveTurn(group.id, { ...turn, replies: turn.replies.filter((r) => r.id !== id), calls })
  }
  const cut = (r: GroupReply): Row => ({
    member: r.member,
    state: "stopped",
    ...(r.partial && { text: r.partial, at: Date.now() }),
  })
  state.settle = (taskId) => {
    for (const r of turn.replies)
      if (r.state === "pending" && r.stage === "queued" && r.member.taskId === taskId && r.id !== undefined)
        put({ member: r.member, state: "stopped" }, r.id)
  }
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
  let starved = false
  const landed: { by: string; text: string }[] = []
  const reply = async ({ member, bot, id, why, fit, direct }: Up): Promise<void> => {
    if (stopped()) return
    if (over()) {
      starved = true
      return
    }
    if (skipped(member)) {
      put({ member, state: "stopped" }, id)
      return
    }
    const row: Row = { member, state: "pending", stage: "reply", why, ...(fit !== undefined && { fit }) }
    put(row, id)
    calls++
    let shownAt = 0
    const onText = (soFar: string) => {
      const now = turn.replies.find((r) => r.id === id)
      const partial = preview(soFar)
      if (running.get(key) !== state || halted || control.signal.aborted || skipped(member)) return
      if (!partial || now?.state !== "pending" || now.stage !== "reply") return
      if (now.typing && Date.now() - shownAt < SHOW_MS) return
      shownAt = Date.now()
      put({ ...row, typing: true, partial }, id)
    }
    const raw = await run(group, bot, prompt(group, member, historyText(earlier), scoped(), files, !direct), {
      signal: signal(member),
      onText,
    }).catch(() => null)
    if (stopped()) return
    const now = turn.replies.find((r) => r.id === id)
    if (skipped(member)) {
      if (now) put(cut(now), id)
      return
    }
    if (raw && !direct && PASSED.test(raw)) {
      put({ member, state: "silent", why: "covered", ...(fit !== undefined && { fit }) }, id)
      return
    }
    const { text, edits } = raw ? takeBoardBlock(raw) : { text: "", edits: [] }
    if (!text && !edits.length) {
      put({ member, state: "failed" }, id)
      return
    }
    const asked = wantsBoard(turn.text)
    const wrote =
      edits.length && asked ? applyBoard(group.id, edits, { kind: "bot", member }, `${turn.seq}.${id}`) : null
    const board = wrote ? [...wrote.added, ...wrote.same, ...wrote.done] : []
    const items = wrote ? wrote.left : asked ? [] : edits.filter((e) => !("done" in e))
    const offer = items.length ? { offer: { items, ...(wrote && { full: true }) } as GroupOffer } : {}
    if (!text && !board.length && !items.length) put({ member, state: "failed" }, id)
    else {
      put({ member, state: "done", text, why, at: Date.now(), ...(board.length && { board }), ...offer }, id)
      landed.push({ by: member.taskId, text })
    }
  }
  let ended: GroupTurn["ended"] = "quiet"
  try {
    const direct: Up[] = []
    for (const member of order.filter((m) => owed.includes(m))) {
      const bot = await find(member).catch(() => null)
      if (stopped()) throw STOP
      if (!bot) put({ member, state: "unavailable" })
      else {
        const id = put({ member, state: "pending", stage: "queued", why: "asked" })
        direct.push({ member, bot, why: "asked", direct: true, id })
      }
    }
    let volunteers = 0
    const verdicts: { member: GroupMember; bot: BotRecord; id: number; fit: number; ask: boolean }[] = []
    const others = !owed.length && quietPost(turn.text) ? [] : order.filter((m) => !owed.includes(m))
    const judging = pool(others, GROUP_LIMIT, async (member) => {
      if (stopped() || skipped(member)) return
      const bot = await find(member).catch(() => null)
      if (stopped() || skipped(member)) return
      if (!bot) {
        put({ member, state: "unavailable" })
        return
      }
      if (over()) {
        starved = true
        return
      }
      const id = put({ member, state: "pending", stage: "judge" })
      const verdict = await judge(member, bot, false)
      if (stopped()) return
      if (skipped(member)) put({ member, state: "stopped" }, id)
      else if (!verdict) put({ member, state: "failed", stage: "judge" }, id)
      else if (verdict.speak) {
        volunteers++
        await reply({ member, bot, id, why: verdict.why, fit: verdict.fit, direct: false })
      } else {
        put({ member, state: "silent", why: verdict.why, fit: verdict.fit }, id)
        verdicts.push({ member, bot, id, fit: verdict.fit, ask: verdict.ask })
      }
    })
    await Promise.all([judging, pool(direct, GROUP_LIMIT, reply)])
    if (stopped()) throw STOP
    if (!owed.length && !volunteers && (asksForReply(turn.text) || verdicts.some((v) => v.ask))) {
      const pick = verdicts
        .filter((v) => !skipped(v.member))
        .toSorted((a, b) => rank(a.member) - rank(b.member))
        .reduce<(typeof verdicts)[number] | null>((best, v) => (!best || v.fit > best.fit ? v : best), null)
      if (pick) {
        await reply({ member: pick.member, bot: pick.bot, id: pick.id, why: "asked", fit: pick.fit, direct: true })
        if (stopped()) throw STOP
      }
    }
    const asked = new Set<string>()
    const heard = (m: GroupMember) =>
      landed.slice(landed.findLastIndex((r) => r.by === m.taskId) + 1).some((r) => names(r.text, m))
    for (;;) {
      if (stopped()) throw STOP
      const member = order.find((m) => !asked.has(m.taskId) && !skipped(m) && heard(m))
      if (!member) break
      if (over()) {
        starved = true
        break
      }
      asked.add(member.taskId)
      const bot = await find(member).catch(() => null)
      if (!bot) continue
      const id = put({ member, state: "pending", stage: "judge" })
      const verdict = await judge(member, bot, true)
      if (stopped()) throw STOP
      if (!verdict?.speak || skipped(member)) drop(id)
      else await reply({ member, bot, id, why: verdict.why, fit: verdict.fit, direct: false })
    }
    if (starved) ended = "fuse"
  } catch (err) {
    if (err === STOP) ended = overtime ? "fuse" : "stopped"
    else throw err
  } finally {
    clearTimeout(timer)
    running.delete(key)
    clearStop(group.id, turn.seq)
    const { open: _, ...rest } = turn
    const replies = rest.replies.flatMap((r): GroupReply[] => {
      if (r.state !== "pending") return [r]
      return r.stage === "reply" ? [{ id: r.id, ...cut(r) }] : []
    })
    turn = saveTurn(group.id, { ...rest, replies, calls, ended })
  }
}

const STOP = Symbol("stop")
