import { withoutReactions } from "../cards/react.ts"
import { applyBoard, takeBoardBlock } from "./group-board.ts"
import { type RunOptions, runMember } from "./group-member.ts"
import { settleOffer } from "./group-offer.ts"
import { JUDGE_PART, attached, historyText, judgePrompt, prompt, readVerdict } from "./group-prompt.ts"
import { type Wake, runsInSession } from "./group-session.ts"
import {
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
  GROUP_LIMIT,
  GROUP_PASS,
  GROUP_TURN_MS,
  type GroupFault,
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
import type { BotRecord } from "./store.ts"

export { judgePrompt, readVerdict, type Verdict } from "./group-prompt.ts"
export { textWatch } from "./group-stream.ts"
export { answerGroupAsk, type RunOptions, runMember } from "./group-member.ts"

const PASSED = new RegExp(`^\\W*${GROUP_PASS}\\W*$`, "i")

export function preview(soFar: string): string {
  const text = soFar.replace(/\n?```board[\s\S]*$/, "").trim()
  const said = withoutReactions(text).trim()
  return GROUP_PASS.startsWith(said.toUpperCase()) || PASSED.test(said) ? "" : text
}

const AUTH =
  /not (logged|signed) in|please (run \/login|log ?in|sign in)|auth(entication)? (required|failed)|\b401 unauthori[sz]ed|invalid (api|x-api) key|(oauth )?token (has )?(expired|been revoked)/i

export function groupFault(err: unknown): GroupFault {
  const e = err as { killed?: boolean; signal?: string; name?: string; message?: string; declined?: boolean } | null
  if (e?.declined) return "declined"
  if (e?.killed && e.signal === "SIGTERM" && e.name !== "AbortError") return "timeout"
  return AUTH.test(e?.message ?? String(err)) ? "auth" : "engine"
}

function judgeFailed(bot: BotRecord, why: string, fault: GroupFault): GroupFault {
  console.error(`Group judgment by ${bot.id} failed (${fault}): ${why}`)
  return fault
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
const STOP = Symbol("stop")

const names = (text: string, m: GroupMember) =>
  [m.name, `@${m.handle}`].some((name) => {
    const word = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    return new RegExp(`(?<![A-Za-z0-9_-])${word}(?![A-Za-z0-9_-])`, "i").test(text)
  })

interface MemberReplyTask {
  readonly member: GroupMember
  readonly bot: BotRecord
  readonly id: number
  readonly why: GroupWhy
  readonly fit?: number
  readonly direct: boolean
}

type MemberRunner = (group: BotGroup, bot: BotRecord, input: string, opts: RunOptions) => Promise<string>
export type MemberWaker = (group: BotGroup, member: GroupMember, bot: BotRecord, wake: Wake) => Promise<void>

interface GroupTurnContext {
  readonly key: string
  readonly group: BotGroup
  readonly state: Running
  readonly files: ReturnType<typeof attached>
  readonly earlier: readonly GroupTurn[]
  readonly root: ReturnType<typeof readMessage> extends infer R
    ? R extends { quote?: infer Q }
      ? Q
      : undefined
    : undefined
  readonly order: readonly GroupMember[]
  readonly owed: readonly GroupMember[]
  readonly find: (member: GroupMember) => Promise<BotRecord | null>
  readonly run: MemberRunner
  readonly wake?: MemberWaker
  readonly budget: { readonly calls: number; readonly ms: number }
  turn: StartedTurn["turn"]
  calls: number
  next: number
  halted: boolean
  overtime: boolean
  starved: boolean
  budgetMs: number
  asks: number
  pausedAt: number
  readonly spoke: Set<number>
  readonly landed: { by: string; text: string }[]
}

function cutReplyRow(r: GroupReply): Row {
  return {
    member: r.member,
    state: "stopped",
    ...(r.partial && { text: r.partial, at: Date.now() }),
  }
}

function isTurnStopped(ctx: GroupTurnContext): boolean {
  if (!ctx.halted) ctx.halted = ctx.state.control.signal.aborted || groupStopped(ctx.group.id, ctx.turn.seq)
  return ctx.halted
}

function isOverBudget(ctx: GroupTurnContext): boolean {
  return ctx.overtime || ctx.calls >= ctx.budget.calls
}

function isMemberSkipped(ctx: GroupTurnContext, m: GroupMember): boolean {
  return ctx.state.skipped.has(m.taskId)
}

function memberSignal(ctx: GroupTurnContext, m: GroupMember): AbortSignal {
  let own = ctx.state.members.get(m.taskId)
  if (!own) {
    own = new AbortController()
    const mine = own
    ctx.state.control.signal.addEventListener("abort", () => mine.abort(), { once: true })
    ctx.state.members.set(m.taskId, own)
  }
  return own.signal
}

function waitFor(ctx: GroupTurnContext, open: boolean): void {
  if (open && ctx.asks++ === 0) ctx.pausedAt = Date.now()
  if (!open && ctx.asks > 0 && --ctx.asks === 0) {
    const waited = Date.now() - ctx.pausedAt
    ctx.budgetMs += waited
    ctx.turn = { ...ctx.turn, deadline: ctx.turn.deadline + waited }
  }
}

function putReply(ctx: GroupTurnContext, row: Row, id = ctx.next++): number {
  const at = ctx.turn.replies.findIndex((r) => r.id === id)
  const replies = [...ctx.turn.replies]
  const first = !ctx.spoke.has(id) && !!(row.partial || row.text)
  const last = replies.findLastIndex((r) => r.id !== undefined && ctx.spoke.has(r.id))
  if (first) ctx.spoke.add(id)
  if (first && at >= 0 && last >= 0 && at !== last + 1) {
    replies.splice(at, 1)
    replies.splice(at < last ? last : last + 1, 0, { id, ...row })
  } else replies.splice(at < 0 ? replies.length : at, at < 0 ? 0 : 1, { id, ...row })
  ctx.turn = saveTurn(ctx.group.id, { ...ctx.turn, replies, calls: ctx.calls })
  return id
}

function dropReply(ctx: GroupTurnContext, id: number): void {
  ctx.turn = saveTurn(ctx.group.id, {
    ...ctx.turn,
    replies: ctx.turn.replies.filter((r) => r.id !== id),
    calls: ctx.calls,
  })
}

function judgeMember(ctx: GroupTurnContext, member: GroupMember, bot: BotRecord, again: boolean) {
  ctx.calls++
  const scoped = ctx.root ? { ...ctx.turn, root: ctx.root } : ctx.turn
  return ctx
    .run(ctx.group, bot, judgePrompt(ctx.group, member, historyText(ctx.earlier, JUDGE_PART), scoped, again), {
      judge: true,
      signal: memberSignal(ctx, member),
      seq: ctx.turn.seq,
      ...(ctx.turn.thread && { thread: ctx.turn.thread }),
    })
    .then(
      (out) => readVerdict(out) ?? judgeFailed(bot, `unreadable answer (${out.length} characters)`, "answer"),
      (err) => judgeFailed(bot, err instanceof Error ? err.message.split("\n")[0] : String(err), groupFault(err)),
    )
}

async function runMemberReply(
  ctx: GroupTurnContext,
  { member, bot, id, why, fit, direct }: MemberReplyTask,
): Promise<void> {
  if (isTurnStopped(ctx)) return
  if (isOverBudget(ctx)) {
    ctx.starved = true
    return
  }
  if (isMemberSkipped(ctx, member)) {
    putReply(ctx, { member, state: "stopped" }, id)
    return
  }
  if (ctx.wake && !ctx.turn.thread && runsInSession(bot)) {
    dropReply(ctx, id)
    await ctx
      .wake(ctx.group, member, bot, {
        trigger: ctx.turn.seq,
        seq: ctx.turn.seq,
        called: ctx.owed.includes(member),
      })
      .catch((err) => {
        console.error(`Group session of ${bot.id} did not start: ${err}`)
        putReply(ctx, { member, state: "failed", fault: "engine" })
      })
    return
  }
  const row: Row = { member, state: "pending", stage: "reply", why, ...(fit !== undefined && { fit }) }
  putReply(ctx, row, id)
  ctx.calls++
  let shownAt = 0
  const onText = (soFar: string) => {
    const now = ctx.turn.replies.find((r) => r.id === id)
    const partial = preview(soFar)
    if (
      running.get(ctx.key) !== ctx.state ||
      ctx.halted ||
      ctx.state.control.signal.aborted ||
      isMemberSkipped(ctx, member)
    )
      return
    if (!partial || now?.state !== "pending" || now.stage !== "reply") return
    if (now.typing && Date.now() - shownAt < SHOW_MS) return
    shownAt = Date.now()
    putReply(ctx, { ...row, typing: true, partial, ...(now.ask && { ask: now.ask }) }, id)
  }
  const scoped = ctx.root ? { ...ctx.turn, root: ctx.root } : ctx.turn
  let fault: GroupFault = "engine"
  const raw = await ctx
    .run(ctx.group, bot, prompt(ctx.group, member, historyText(ctx.earlier), scoped, ctx.files, !direct), {
      signal: memberSignal(ctx, member),
      onText,
      onAsk: (card) => {
        const now = ctx.turn.replies.find((r) => r.id === id)
        if (!now || now.state !== "pending") return
        const { ask: had, ...base } = now
        if (!had !== !card) waitFor(ctx, card !== null)
        putReply(ctx, card ? { ...base, ask: card } : base, id)
      },
      seq: ctx.turn.seq,
      ...(ctx.turn.thread && { thread: ctx.turn.thread }),
    })
    .catch((err) => {
      fault = groupFault(err)
      return null
    })
  const open = ctx.turn.replies.find((r) => r.id === id)
  if (open?.ask) {
    waitFor(ctx, false)
    const { ask: _, ...base } = open
    putReply(ctx, base, id)
  }
  if (isTurnStopped(ctx)) return
  const now = ctx.turn.replies.find((r) => r.id === id)
  if (isMemberSkipped(ctx, member)) {
    if (now) putReply(ctx, cutReplyRow(now), id)
    return
  }
  const said = raw && !direct ? withoutReactions(raw) : ""
  if (raw && !direct && PASSED.test(said)) {
    const react = raw.slice(0, raw.length - said.length).trim()
    const rest = { why: "covered" as const, ...(fit !== undefined && { fit }) }
    putReply(
      ctx,
      react ? { member, state: "done", text: react, at: Date.now(), ...rest } : { member, state: "silent", ...rest },
      id,
    )
    return
  }
  const { text, edits } = raw ? takeBoardBlock(raw) : { text: "", edits: [] }
  if (!text && !edits.length) {
    putReply(ctx, { member, state: "failed", ...(!raw && { fault }) }, id)
    return
  }
  const asked = wantsBoard(ctx.turn.text)
  const wrote =
    edits.length && asked ? applyBoard(ctx.group.id, edits, { kind: "bot", member }, `${ctx.turn.seq}.${id}`) : null
  const board = wrote ? [...wrote.added, ...wrote.same, ...wrote.done] : []
  const items = wrote ? wrote.left : asked ? [] : edits.filter((e) => !("done" in e))
  const offer = items.length ? { offer: { items, ...(wrote && { full: true }) } as GroupOffer } : {}
  if (!text && !board.length && !items.length) putReply(ctx, { member, state: "failed" }, id)
  else {
    putReply(ctx, { member, state: "done", text, why, at: Date.now(), ...(board.length && { board }), ...offer }, id)
    ctx.landed.push({ by: member.taskId, text: withoutReactions(text) })
  }
}

async function runInitialRound(ctx: GroupTurnContext): Promise<void> {
  const direct: MemberReplyTask[] = []
  for (const member of ctx.order.filter((m) => ctx.owed.includes(m))) {
    const bot = await ctx.find(member).catch(() => null)
    if (isTurnStopped(ctx)) throw STOP
    if (!bot) putReply(ctx, { member, state: "unavailable" })
    else {
      const id = putReply(ctx, { member, state: "pending", stage: "queued", why: "asked" })
      direct.push({ member, bot, why: "asked", direct: true, id })
    }
  }
  let volunteers = 0
  const verdicts: { member: GroupMember; bot: BotRecord; id: number; fit: number; ask: boolean }[] = []
  const others = !ctx.owed.length && quietPost(ctx.turn.text) ? [] : ctx.order.filter((m) => !ctx.owed.includes(m))
  const judging = pool(others, GROUP_LIMIT, async (member) => {
    if (isTurnStopped(ctx) || isMemberSkipped(ctx, member)) return
    const bot = await ctx.find(member).catch(() => null)
    if (isTurnStopped(ctx) || isMemberSkipped(ctx, member)) return
    if (!bot) {
      putReply(ctx, { member, state: "unavailable" })
      return
    }
    if (isOverBudget(ctx)) {
      ctx.starved = true
      return
    }
    const id = putReply(ctx, { member, state: "pending", stage: "judge" })
    const verdict = await judgeMember(ctx, member, bot, false)
    if (isTurnStopped(ctx)) return
    if (isMemberSkipped(ctx, member)) putReply(ctx, { member, state: "stopped" }, id)
    else if (typeof verdict === "string") putReply(ctx, { member, state: "failed", stage: "judge", fault: verdict }, id)
    else if (verdict.speak) {
      volunteers++
      await runMemberReply(ctx, { member, bot, id, why: verdict.why, fit: verdict.fit, direct: false })
    } else {
      putReply(ctx, { member, state: "silent", why: verdict.why, fit: verdict.fit }, id)
      verdicts.push({ member, bot, id, fit: verdict.fit, ask: verdict.ask })
    }
  })
  await Promise.all([judging, pool(direct, GROUP_LIMIT, (task) => runMemberReply(ctx, task))])
  if (isTurnStopped(ctx)) throw STOP
  if (!ctx.owed.length && !volunteers && (asksForReply(ctx.turn.text) || verdicts.some((v) => v.ask))) {
    const pick = verdicts
      .filter((v) => !isMemberSkipped(ctx, v.member))
      .toSorted((a, b) => ctx.order.indexOf(a.member) - ctx.order.indexOf(b.member))
      .reduce<(typeof verdicts)[number] | null>((best, v) => (!best || v.fit > best.fit ? v : best), null)
    if (pick) {
      await runMemberReply(ctx, {
        member: pick.member,
        bot: pick.bot,
        id: pick.id,
        why: "asked",
        fit: pick.fit,
        direct: true,
      })
      if (isTurnStopped(ctx)) throw STOP
    }
  }
}

async function runFollowUpMentions(ctx: GroupTurnContext): Promise<void> {
  const asked = new Set<string>()
  const heard = (m: GroupMember) =>
    ctx.landed.slice(ctx.landed.findLastIndex((r) => r.by === m.taskId) + 1).some((r) => names(r.text, m))
  for (;;) {
    if (isTurnStopped(ctx)) throw STOP
    const member = ctx.order.find((m) => !asked.has(m.taskId) && !isMemberSkipped(ctx, m) && heard(m))
    if (!member) break
    if (isOverBudget(ctx)) {
      ctx.starved = true
      break
    }
    asked.add(member.taskId)
    const bot = await ctx.find(member).catch(() => null)
    if (!bot) continue
    const id = putReply(ctx, { member, state: "pending", stage: "judge" })
    const verdict = await judgeMember(ctx, member, bot, true)
    if (isTurnStopped(ctx)) throw STOP
    if (isMemberSkipped(ctx, member)) dropReply(ctx, id)
    else if (typeof verdict === "string") putReply(ctx, { member, state: "failed", stage: "judge", fault: verdict }, id)
    else if (!verdict.speak) dropReply(ctx, id)
    else await runMemberReply(ctx, { member, bot, id, why: verdict.why, fit: verdict.fit, direct: false })
  }
}

export async function answerGroup(
  { group, turn }: StartedTurn,
  find: (member: GroupMember) => Promise<BotRecord | null>,
  run: MemberRunner = runMember,
  budget = { calls: GROUP_CALLS, ms: GROUP_TURN_MS },
  wake?: MemberWaker,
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
  const ctx: GroupTurnContext = {
    key,
    group,
    state,
    files,
    earlier,
    root: turn.thread ? readMessage(group.id, turn.thread)?.quote : undefined,
    order: groupOrder(group.members, turn, turn.seq),
    owed: groupOwed(group.members, turn),
    find,
    run,
    ...(wake && { wake }),
    budget,
    turn,
    calls: 0,
    next: 1,
    halted: false,
    overtime: false,
    starved: false,
    budgetMs: budget.ms,
    asks: 0,
    pausedAt: 0,
    spoke: new Set<number>(),
    landed: [],
  }
  const began = Date.now()
  const timer = setInterval(
    () => {
      if (ctx.asks > 0 || Date.now() - began < ctx.budgetMs) return
      ctx.overtime = true
      control.abort()
    },
    Math.min(250, budget.ms),
  )
  state.settle = (taskId) => {
    for (const r of ctx.turn.replies)
      if (r.state === "pending" && r.stage === "queued" && r.member.taskId === taskId && r.id !== undefined)
        putReply(ctx, { member: r.member, state: "stopped" }, r.id)
  }

  let ended: GroupTurn["ended"] = "quiet"
  try {
    await runInitialRound(ctx)
    await runFollowUpMentions(ctx)
    if (ctx.starved) ended = "fuse"
  } catch (err) {
    if (err === STOP) ended = ctx.overtime ? "fuse" : "stopped"
    else throw err
  } finally {
    clearInterval(timer)
    running.delete(key)
    clearStop(group.id, ctx.turn.seq)
    const { open: _, ...rest } = ctx.turn
    const replies = rest.replies.flatMap((r): GroupReply[] => {
      if (r.state !== "pending") return [r]
      return r.stage === "reply" ? [{ id: r.id, ...cutReplyRow(r) }] : []
    })
    ctx.turn = saveTurn(group.id, { ...rest, replies, calls: ctx.calls, ended })
  }
}
