import { mkdirSync, renameSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { saysQuiet, withoutEngineNotes, withoutQuietLine } from "../../bots/quiet.ts"
import { cardTextStream } from "../../cards/cards.ts"
import { type BotReact, reactionGate, readReactions } from "../../cards/react.ts"
import { withoutSentFrom } from "../../connectors/bot-entry.ts"
import { failureDetailFromPayload } from "../core/failure-text.ts"
import type { createDaemonReporter } from "../hooks/daemon-reporter.ts"
import type { EngineActivityDetail, EngineActivityKind } from "../hooks/hook-events.ts"
import { knownFailure } from "../session/start-failure.ts"
import { askQueue } from "./ask-queue.ts"
import { type FollowUp, type WaitingFollowUp, followUps } from "./follow-ups.ts"
import {
  ASK_REPLIED,
  type HeadlessAsk,
  type HeadlessHost,
  type HeadlessLive,
  type HeadlessMode,
  deferredGate,
  outputTail,
  plainTitle,
  replyKey,
} from "./live.ts"
import { type MessageIds, NO_IDS } from "./message-ids.ts"
import { type PeerHold, peerHold } from "./peer-hold.ts"
import type { TurnPhase } from "./turn-progress.ts"

const FLUSH_MS = 50
const MOVED_MS = 1000
const SENT_KEPT = 10
const ENGINE_WRITES_UNREAD_AFTER_TURN_MS = 3000
const SLASH_COMMAND = /^\/[\w:-]+(\s|$)/
export const idleTool = { tool: null, toolId: undefined, output: "" }
export const idleTurn = {
  working: false,
  progress: null,
  compacting: false,
  text: "",
  ask: null,
  typing: false,
  reacts: undefined,
  ...idleTool,
}

export const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export const askPick = (ask: HeadlessLive["ask"], words: string) =>
  ask && /^\d+$/.test(words) ? ask.options[Number(words) - 1] : undefined

export interface HostIO {
  readonly out: (text: string) => void
  readonly say: (text: string) => void
  readonly fresh: () => void
  readonly note: (text: string) => void
  readonly prose: ReturnType<typeof cardTextStream>
  readonly title: (working: boolean) => void
  markMidLine(): void
}

export function createHostIO(name: string): HostIO {
  const out = (text: string): void => void process.stdout.write(text.replace(/\r?\n/g, "\r\n"))
  let atLineStart = true
  const say = (text: string): void => {
    if (!text) return
    out(text)
    atLineStart = text.endsWith("\n")
  }
  const fresh = (): void => {
    if (!atLineStart) say("\n")
  }
  const note = (text: string): void => say(`\x1b[2m${text}\x1b[0m\n`)
  const prose = cardTextStream(say)
  const title = (working: boolean): void => void process.stdout.write(`\x1b]0;${working ? "⠂" : "✳"} ${name}\x07`)
  return {
    out,
    say,
    fresh,
    note,
    prose,
    title,
    markMidLine: () => {
      atLineStart = false
    },
  }
}

export interface LiveStateStore {
  get(): Omit<HeadlessLive, "pid">
  set(patch: Partial<Omit<HeadlessLive, "pid">>): void
  writeNow(): void
  clearTimer(): void
}

export function createLiveState(
  engine: string,
  modes: readonly HeadlessMode[],
  livePath: string | null,
): LiveStateStore {
  let state: Omit<HeadlessLive, "pid"> = {
    engine,
    canRenew: true,
    followUps: true,
    followUpsKept: true,
    defersCards: true,
    ...idleTurn,
    mode: null,
    modes,
    settled: "",
    model: null,
  }
  let timer: ReturnType<typeof setTimeout> | null = null
  let closed = false
  const writeNow = (): void => {
    if (timer) clearTimeout(timer)
    timer = null
    if (!livePath || closed) return
    try {
      mkdirSync(dirname(livePath), { recursive: true })
      writeFileSync(`${livePath}.tmp`, JSON.stringify({ pid: process.pid, ...state } satisfies HeadlessLive))
      renameSync(`${livePath}.tmp`, livePath)
    } catch {}
  }
  return {
    get: () => state,
    set: (patch) => {
      if (closed) return
      state = { ...state, ...patch }
      timer ??= setTimeout(writeNow, FLUSH_MS)
    },
    writeNow,
    clearTimer: () => {
      closed = true
      if (timer) clearTimeout(timer)
    },
  }
}

export interface HostTurnState {
  sessionId: string
  interrupted: boolean
  checkin: boolean
  since: number
  compactingIdle: boolean
  handoff: string | null
  stops: number
  accept: () => void
  answer: ((key: string) => void) | null
  opening?: Promise<void> | null
  submit: (text: string) => void
  steer?: (text: string, id: string) => Promise<boolean>
  unsteer?: (id: string) => Promise<boolean>
  steersInto?: "now" | "step"
  interrupt: (hard: boolean) => void
}

export interface HeadlessHostContext {
  readonly engine: string
  readonly cwd: string
  readonly reacts?: boolean
  readonly ids?: MessageIds
  readonly followUpsPath?: string | null
  readonly onFollowUps?: (waiting: readonly WaitingFollowUp[]) => void
  readonly io: HostIO
  readonly live: LiveStateStore
  readonly reporter: ReturnType<typeof createDaemonReporter>
  readonly turn: HostTurnState
  readonly report: (kind: EngineActivityKind, detail?: EngineActivityDetail, silent?: true) => void
  readonly nudged?: (ended: EngineActivityKind, since: number) => void
}

export function createHeadlessHostBridge(ctx: HeadlessHostContext): {
  readonly host: HeadlessHost
  readonly turnStart: () => void
  readonly defer: (own?: boolean) => void
  readonly reply: (text: string, own?: boolean) => void
  readonly busy: () => boolean
  readonly pending: ReturnType<typeof followUps>
  readonly peers: PeerHold
} {
  const { io, live, reporter, turn, report } = ctx
  const turnStart = (): void => {
    if (turn.compactingIdle) {
      turn.compactingIdle = false
      return
    }
    if (live.get().working || turn.checkin) return
    const now = Date.now()
    live.set({
      working: true,
      movedAt: now,
      error: null,
      failure: null,
      stopped: false,
      progress: { startedAt: now, movedAt: now, phase: "preparing" },
    })
    io.title(true)
    report("turn-start")
  }
  const setCompacting = (active: boolean): void => {
    const state = live.get()
    if (active) {
      if (state.compacting) return
      io.fresh()
      io.note("[compacting]")
      if (!turn.checkin) {
        if (!state.working) {
          turn.compactingIdle = true
          live.set({ working: true, compacting: true, ...idleTool, error: null, failure: null })
          io.title(true)
          report("turn-start")
        } else {
          live.set({ compacting: true, ...idleTool })
        }
      }
      report("pre-compact")
      return
    }
    if (!state.compacting) return
    const wasIdle = turn.compactingIdle
    turn.compactingIdle = false
    if (wasIdle) {
      live.set({ working: false, compacting: false })
      io.title(false)
      report("session-start")
      pending.drain()
    } else {
      live.set({ compacting: false })
    }
  }
  const compacted = (): void => {
    setCompacting(false)
    io.fresh()
    io.note("[compacted]")
    report("post-compact")
  }
  const keep = (card: HeadlessAsk): void =>
    void reporter.raiseGate(deferredGate(card)).then((kept) => {
      if (!kept) io.note(`could not keep "${card.title}" open for later`)
    })
  const defer = (own = false): void => {
    const card = live.get().ask
    if (!card) return
    const key = replyKey(card, own)
    turn.answer?.(key)
    if (key === ASK_REPLIED && !card.steps) keep(card)
  }
  const reply = (text: string, own = false) => {
    const shown = withoutEngineNotes(text)
    io.fresh()
    if (shown) io.say(`> ${withoutSentFrom(shown)}\n`)
    defer(own)
    turn.submit(text.trim())
  }
  const busy = () => live.get().working || turn.checkin
  const stop = () => {
    if (!turn.interrupted) turn.interrupt(false)
  }
  const wentIn = ({ id, text, at = Date.now(), unlisted }: FollowUp) => {
    if (ctx.onFollowUps && !unlisted && !SLASH_COMMAND.test(text))
      live.set({ followUpsSent: [...(live.get().followUpsSent ?? []).slice(1 - SENT_KEPT), { id, text, at }] })
  }
  const goIn = (item: FollowUp) => {
    wentIn(item)
    reply(item.text)
  }
  const pending = followUps(busy, goIn, stop, ctx.followUpsPath, ctx.onFollowUps, {
    takes: (text) => turn.steer !== undefined && !SLASH_COMMAND.test(text),
    give: (text, id) => turn.steer?.(text, id) ?? Promise.resolve(false),
    takeBack: (id) => turn.unsteer?.(id) ?? Promise.resolve(false),
    keeps: () => turn.steersInto === "now",
  })
  const read = (id: string): void => {
    const item = pending.read(id)
    if (!item) return
    ctx.ids?.read(id)
    io.prose.end()
    io.fresh()
    io.say(`> ${withoutSentFrom(withoutEngineNotes(item.text))}\n`)
    wentIn(item)
    if (turn.checkin) {
      turn.checkin = false
      live.set({ checkin: false, nudge: false })
    }
    turnStart()
    const { progress } = live.get()
    if (progress) live.set({ progress: { ...progress, startedAt: item.at ?? Date.now() } })
  }
  const yieldToWaiting = (): void => {
    if (pending.waiting().some((item) => !item.hold && !SLASH_COMMAND.test(item.text))) defer()
  }
  const peers = peerHold({
    asking: () => live.get().ask !== null,
    watched: () => reporter.ownerWatching(),
    deliver: (text, id) => void ((!live.get().ask && pending.keepUnread(id, text)) || reply(text)),
    path: ctx.followUpsPath ? `${ctx.followUpsPath}.peers` : null,
  })
  const actions = { turnStart, setCompacting, compacted, keep, pending, read, yieldToWaiting, peers }
  return { host: buildHostCallbacks(ctx, actions), turnStart, defer, reply, busy, pending, peers }
}

function failureDetail(engine: string, error: string): EngineActivityDetail {
  const detail = failureDetailFromPayload({ error_message: error })
  return detail.failure !== "billing" && knownFailure(engine, error)?.cause === "usageLimit"
    ? { ...detail, failure: "rate_limit" }
    : detail
}

function forgetSent(live: LiveStateStore): void {
  const written = new Set(live.get().followUpsSent?.map((one) => one.id))
  if (written.size === 0) return
  setTimeout(() => {
    live.set({ followUpsSent: live.get().followUpsSent?.filter((one) => !written.has(one.id)) })
  }, ENGINE_WRITES_UNREAD_AFTER_TURN_MS).unref?.()
}

function buildHostCallbacks(
  ctx: HeadlessHostContext,
  actions: {
    readonly turnStart: () => void
    readonly setCompacting: (active: boolean) => void
    readonly compacted: () => void
    readonly keep: (card: HeadlessAsk) => void
    readonly pending: ReturnType<typeof followUps>
    readonly read: (id: string) => void
    readonly yieldToWaiting: () => void
    readonly peers: PeerHold
  },
): HeadlessHost {
  const { engine, cwd, io, live, turn, report, ids = NO_IDS } = ctx
  const gate = ctx.reacts ? reactionGate() : null
  let inReply = 0
  let reacted = false
  let said = false
  const react = (now: readonly BotReact[]): void => {
    const fresh = now.slice(inReply)
    if (turn.checkin || fresh.length === 0) return
    inReply = now.length
    reacted = true
    live.set({ reacts: [...(live.get().reacts ?? []), ...ids.landing(fresh)] })
  }
  const moved = (phase?: TurnPhase): void => {
    const was = live.get().progress
    if (!was) return
    const now = Date.now()
    if ((!phase || phase === was.phase) && now - was.movedAt < MOVED_MS) return
    live.set({ progress: { ...was, movedAt: now, phase: phase ?? was.phase } })
  }
  const asks = askQueue(
    (card) => {
      const title = plainTitle(card)
      io.fresh()
      io.say(`\x1b[33m? ${title}\x1b[0m\n`)
      for (const line of card.body) io.note(`  ${line}`)
      card.options.forEach((option, i) => io.say(`  ${i + 1}) ${option.label}\n`))
      live.set({ ask: card })
      turn.answer = asks.answer
      report("awaiting-input", { waiting: "permission", note: title })
    },
    () => {
      turn.answer = null
      moved()
      live.set({ ask: null })
      actions.peers.settled()
      report("turn-start")
      if (live.get().working || turn.checkin) return
      report("turn-complete")
      actions.pending.drain()
    },
  )
  return {
    cwd,
    say: io.say,
    note: io.note,
    stream: (delta) => {
      if (!delta) return
      turn.accept()
      const shown = gate ? gate.push(delta) : delta
      if (shown) {
        if (live.get().text === "") io.fresh()
        io.prose.push(shown)
      }
      actions.turnStart()
      if (gate) react(gate.reacts())
      if (turn.checkin) return
      moved("writing")
      if (shown) live.set({ text: live.get().text + shown })
    },
    settle: (text) => {
      if (text.trim()) turn.accept()
      const unshown = gate?.end()
      const read = gate ? readReactions(text) : { reacts: [], text }
      if (saysQuiet(text) || (gate && read.text.trim() === "" && text.trim() !== "")) {
        if (turn.checkin) return
        io.prose.end()
        react(read.reacts)
        inReply = 0
        ids.answered()
        said ||= saysQuiet(text)
        live.set({ settled: "", text: "" })
        return
      }
      if (turn.checkin) {
        turn.checkin = false
        live.set({ checkin: false })
        actions.turnStart()
      }
      if (unshown) io.prose.push(unshown)
      io.prose.end()
      moved("preparing")
      react(read.reacts)
      inReply = 0
      ids.answered()
      said ||= read.text.trim() !== ""
      live.set({ settled: withoutQuietLine(read.text), settledAt: Date.now(), text: "" })
    },
    tool: (label, toolId) => {
      if (label) {
        turn.accept()
        io.prose.end()
        io.fresh()
        io.note(`[tool] ${label}`)
        actions.turnStart()
      }
      actions.pending.drain()
      if (turn.checkin) return
      moved(label ? "tool" : "preparing")
      live.set({ tool: label, toolId, output: "" })
    },
    output: (text) => {
      const tail = outputTail(text)
      if (turn.checkin || !live.get().tool || tail === live.get().output) return
      moved()
      live.set({ output: tail })
    },
    moved,
    plan: (plan) => {
      const was = live.get().progress
      if (was) live.set({ progress: { ...was, movedAt: Date.now(), plan } })
    },
    compacting: actions.setCompacting,
    compacted: actions.compacted,
    update: live.set,
    turnStart: actions.turnStart,
    turnEnd: (error) => {
      gate?.end()
      const onlyReacted = reacted && !said
      inReply = 0
      reacted = false
      said = false
      forgetSent(live)
      if (engine === "codex") asks.answerAll(ASK_REPLIED)
      else if (error || turn.interrupted) asks.answerAll("deny")
      const asking = asks.open() ? live.get().ask : null
      io.prose.end()
      io.fresh()
      if (turn.interrupted) io.note("Interrupted.")
      else if (error) io.say(`\x1b[31m${error}\x1b[0m\n`)
      const failed = turn.interrupted ? undefined : error
      const shown = turn.checkin ? undefined : failed
      const detail = failed ? failureDetail(engine, failed) : undefined
      live.set({
        ...idleTurn,
        movedAt: Date.now(),
        ask: asking,
        error: shown ?? null,
        failure: shown ? knownFailure(engine, shown) : null,
      })
      io.title(false)
      const ended = turn.interrupted ? "turn-interrupted" : error ? "turn-failed" : "turn-complete"
      if (turn.checkin && live.get().nudge) {
        ctx.nudged?.(ended, turn.since)
        report(ended, detail, true)
      } else if (!asking && !turn.checkin)
        report(ended, ended === "turn-complete" && onlyReacted ? { quiet: true } : detail)
      if (!turn.interrupted && !error) turn.accept()
      turn.checkin = false
      turn.handoff = null
      live.set({ checkin: false })
      turn.compactingIdle = false
      turn.interrupted = false
      if (!asking) actions.pending.drain()
      else actions.pending.unlock()
    },
    ask: (card, signal) => {
      const answer = asks.ask(card, signal)
      actions.yieldToWaiting()
      return answer
    },
    keep: actions.keep,
    read: actions.read,
    unread: actions.pending.release,
    session: (id) => {
      if (id === turn.sessionId) return
      turn.sessionId = id
      live.set({ sessionId: id })
      report(live.get().working ? "turn-start" : "session-start")
    },
  }
}
