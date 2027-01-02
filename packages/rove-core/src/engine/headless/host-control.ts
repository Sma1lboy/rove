import { readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import type { HandoffTicket } from "../../bots/chat-handoff.ts"
import { UNFINISHED } from "../../bots/home/unfinished-rules.ts"
import { BOT_CHECKIN, BOT_RULES_CHANGED } from "../../bots/store.ts"
import { withoutSentFrom } from "../../connectors/bot-entry.ts"
import type { createDaemonReporter } from "../hooks/daemon-reporter.ts"
import { knownFailure } from "../session/start-failure.ts"
import type { followUps } from "./follow-ups.ts"
import { type HostIO, type HostTurnState, type LiveStateStore, askPick, errorText } from "./host-runtime.ts"
import { keepMode } from "./kept-mode.ts"
import {
  ASK_REPLIED,
  HEADLESS_MODES,
  type HeadlessControl,
  type HeadlessFollowUpAck,
  type HeadlessMode,
  type HeadlessSession,
  type HeadlessTaken,
  LOCKED_MODE_MESSAGE,
  canRenewHost,
} from "./live.ts"
import { type MessageIds, NO_IDS } from "./message-ids.ts"
import type { PeerHold } from "./peer-hold.ts"
import { openQuestion } from "./question.ts"
import { typedInput } from "./typed-input.ts"

export function createModeSetter(opts: {
  readonly name: string
  readonly modes: readonly HeadlessMode[]
  readonly locked: readonly HeadlessMode[]
  readonly modePath: string | null
  readonly session: HeadlessSession
  readonly io: HostIO
  readonly live: LiveStateStore
}): (mode: HeadlessMode) => void {
  const { name, modes, locked, modePath, session, io, live } = opts
  return (mode: HeadlessMode): void => {
    const refuse = (message: string): void => {
      io.note(`mode not changed: ${message}`)
      live.set({ modeError: { mode, message, at: Date.now() } })
    }
    const blocked = !modes.includes(mode)
      ? `${name} has no ${mode} mode`
      : locked.includes(mode)
        ? LOCKED_MODE_MESSAGE
        : null
    if (blocked) {
      refuse(blocked)
      return
    }
    const before = live.get().mode
    try {
      if (modePath) keepMode(modePath, mode, true)
    } catch (err) {
      refuse(`the choice could not be saved, so it would be lost on a restart (${errorText(err)})`)
      return
    }
    session.setMode(mode).then(
      () => {
        live.set({ mode, modeError: null })
        io.note(`mode: ${mode}`)
        try {
          if (modePath) keepMode(modePath, mode)
        } catch {}
      },
      (err) => {
        try {
          if (modePath && before) keepMode(modePath, before)
        } catch {}
        refuse(errorText(err))
      },
    )
  }
}

const TOOK_KEPT = 50
const ENGINE_EXIT_MS = 8_000

const tookNow = (live: LiveStateStore, one: HeadlessTaken): void =>
  live.set({ took: [...(live.get().took ?? []).slice(1 - TOOK_KEPT), one] })

const ackNow = (live: LiveStateStore, ack: HeadlessFollowUpAck): void =>
  live.set({ followUpAcks: [...(live.get().followUpAcks ?? []).slice(1 - TOOK_KEPT), ack] })

function takeMessage(
  live: LiveStateStore,
  reply: (text: string, own?: boolean) => void,
  { id, text, own, ask, peer }: Extract<HeadlessControl, { op: "message" }>,
  pending: Pick<ReturnType<typeof followUps>, "keepUnread">,
  peers?: PeerHold,
): void {
  const { took = [], ask: card } = live.get()
  if (took.some((one) => one.id === id)) return
  const refused = ask !== undefined && ask !== openQuestion(card)
  tookNow(live, { id, ...(refused ? { refused } : {}) })
  if (refused) return
  if (peer && peers) peers.take(id, text)
  else if (card || !pending.keepUnread(id, text)) reply(text, own === true)
}

export function createControlDispatch(opts: {
  readonly live: LiveStateStore
  readonly turn: HostTurnState
  readonly pending: ReturnType<typeof followUps>
  readonly peers?: PeerHold
  readonly renew?: () => void
  readonly defer: (own?: boolean) => void
  readonly reply: (text: string, own?: boolean) => void
  readonly setMode: (mode: HeadlessMode) => void
  readonly session: HeadlessSession
  readonly io: HostIO
}): (line: string) => void {
  const { live, turn, pending, defer, reply, setMode, session, io } = opts
  return (line: string): void => {
    let got: HeadlessControl
    try {
      got = JSON.parse(line) as HeadlessControl
    } catch {
      return
    }
    const state = live.get()
    if (got.op === "renew") {
      if (got.pid === process.pid && got.until > Date.now() && got.movedAt === state.movedAt && canRenewHost(state))
        opts.renew?.()
    } else if (got.op === "follow-up") {
      if (pending.add(got.id, got.text, got.when)) tookNow(live, { id: got.id })
    } else if (got.op === "send-now") {
      const { token } = got
      void pending.now(got.id).then((outcome) => {
        if (token)
          ackNow(live, {
            token,
            ok: outcome === "now",
            ...(outcome === "now" ? {} : { reason: outcome === "sending" ? "sending" : "not-found" }),
          })
      })
    } else if (got.op === "cancel-follow-up") {
      const { token } = got
      void pending
        .cancel(got.id)
        .then((outcome) => ackNow(live, { token, ok: outcome.ok, ...(outcome.ok ? {} : { reason: outcome.reason }) }))
    } else if (got.op === "answer" && state.ask?.id === got.id && got.key === ASK_REPLIED) defer()
    else if (got.op === "answer" && state.ask?.id === got.id) turn.answer?.(got.key)
    else if (got.op === "reply" && typeof got.text === "string" && got.text.trim())
      reply(got.text, got.own === true && (got.ask === undefined || got.ask === openQuestion(state.ask)))
    else if (got.op === "message" && typeof got.id === "string" && typeof got.text === "string" && got.text.trim())
      takeMessage(live, reply, got, pending, opts.peers)
    else if (got.op === "mode" && HEADLESS_MODES.includes(got.mode)) setMode(got.mode)
    else if (got.op === "model" && typeof got.model === "string" && got.model)
      session.setModel(got.model).then(
        () => live.set({ model: got.model, modelError: null }),
        (err) => {
          const message = errorText(err)
          io.note(`model not changed: ${message}`)
          live.set({ modelError: message })
        },
      )
    else if (got.op === "moved" && typeof got.at === "number")
      live.set({
        movedAt: state.movedAt ?? got.at,
        ...(state.movedAt === undefined && typeof got.error === "string"
          ? { error: got.error, failure: knownFailure(state.engine, got.error) }
          : {}),
      })
    else if (got.op === "effort" && typeof got.effort === "string" && got.effort) session.setEffort?.(got.effort)
    else if (
      got.op === "compactWindow" &&
      (got.window === null || typeof got.window === "number") &&
      session.setCompactWindow
    )
      session.setCompactWindow(got.window).then(
        () => live.set({ compactWindow: got.window }),
        (err) => io.note(`compact window not changed: ${errorText(err)}`),
      )
  }
}

export interface HostHandoff {
  readonly take: (text: string) => Promise<HandoffTicket | null>
  readonly drop: () => void
}

export function createSubmitter(opts: {
  readonly cwd: string
  readonly live: LiveStateStore
  readonly turn: HostTurnState
  readonly turnStart: () => void
  readonly session: HeadlessSession
  readonly handoff?: HostHandoff | null
  readonly note?: (text: string) => void
  readonly end?: (error?: string) => void
  readonly ids?: MessageIds
  readonly wakeNote?: () => string
}): (text: string) => void {
  const { cwd, live, turn, turnStart, session, handoff, ids = NO_IDS } = opts
  const note = opts.note ?? (() => {})
  const unsent = (opened: boolean, error?: string): void => {
    if (!opened) return
    if (opts.end) opts.end(error)
    else live.set({ working: false, error: error ?? null })
  }
  const rulesNow = (): string => {
    try {
      return readFileSync(join(cwd, "AGENTS.md"), "utf8")
    } catch {
      return ""
    }
  }
  let rules = rulesNow()
  let clears = 0
  const send = (text: string, wrapped: string, opened: boolean): void => {
    const now = rulesNow()
    const wake = text.includes(BOT_CHECKIN)
    const stale = wake && now !== rules
    const note = wake ? (opts.wakeNote?.() ?? "") : ""
    if (stale) rules = now
    session.send(ids.give(text, `${wrapped}${note}${stale ? `\n\n${BOT_RULES_CHANGED}` : ""}`, opened))
  }
  const after = (step: () => Promise<void> | void, opened = false): void => {
    const mine = (turn.opening ?? Promise.resolve()).then(step).catch((err) => {
      note(`not sent: ${errorText(err)}`)
      unsent(opened, errorText(err))
    })
    turn.opening = mine
    void mine.then(() => {
      if (turn.opening === mine) turn.opening = null
    })
  }
  return (text: string): void => {
    if (text === "/clear") {
      clears++
      live.set({ settled: "", text: "", followUpsSent: [] })
      handoff?.drop()
    }
    const opened = !live.get().working && !turn.checkin
    if (opened || live.get().nudge) live.set({ nudge: text.includes(UNFINISHED) })
    if (opened && text.includes(BOT_CHECKIN)) {
      turn.checkin = true
      turn.since = Date.now()
      live.set({ checkin: true, stopped: false })
    }
    turnStart()
    if (!handoff || text === "/clear") {
      if (turn.opening) after(() => send(text, text, opened), opened)
      else
        try {
          send(text, text, opened)
        } catch (err) {
          note(`not sent: ${errorText(err)}`)
          unsent(opened, errorText(err))
        }
      return
    }
    const stops = turn.stops
    const cleared = clears
    after(async () => {
      let ticket: HandoffTicket | null = null
      if (!turn.handoff) {
        try {
          ticket = await handoff.take(text)
        } catch (err) {
          const why = `the earlier conversation could not be handed over (${errorText(err)})`
          note(`not sent: ${why}. Send it again to retry.`)
          return unsent(opened, why)
        }
      }
      if (turn.stops !== stops || clears !== cleared) {
        note(clears !== cleared ? "Cleared before it was sent." : "Stopped before it was sent.")
        if (opened) turn.interrupted = true
        return unsent(opened)
      }
      if (ticket) turn.handoff = ticket.id
      try {
        send(text, ticket?.text ?? text, opened)
      } catch (err) {
        if (ticket) turn.handoff = null
        throw err
      }
    }, opened)
  }
}

export function takeLine(
  { live, turn, defer }: Pick<Parameters<typeof wireHostStdin>[0], "live" | "turn" | "defer">,
  words: string,
): void {
  const picked = askPick(live.get().ask, words)
  if (picked) return void turn.answer?.(picked.key)
  if (!words) return
  defer(!words.startsWith("[ROVE "))
  turn.submit(words)
}

export function wireHostStdin(opts: {
  readonly io: HostIO
  readonly live: LiveStateStore
  readonly turn: HostTurnState
  readonly modes: readonly HeadlessMode[]
  readonly locked: readonly HeadlessMode[]
  readonly setMode: (mode: HeadlessMode) => void
  readonly defer: (own?: boolean) => void
  readonly shutdown: (code: number) => void
}): void {
  const { io, live, turn, modes, locked, setMode, defer, shutdown } = opts
  const feed = typedInput({
    draft: (draft) => live.set({ draft }),
    echo: (text) => {
      io.out(withoutSentFrom(text))
      io.markMidLine()
    },
    cycle: () => {
      const open = modes.filter((mode) => !locked.includes(mode))
      setMode(open[(open.indexOf(live.get().mode ?? "default") + 1) % open.length] as HeadlessMode)
    },
    interrupt: (hard) => turn.interrupt(hard),
    line: (text) => {
      io.say("\n")
      takeLine({ live, turn, defer }, text.trim())
    },
  })
  if (process.stdin.isTTY) process.stdin.setRawMode(true)
  process.stdin.setEncoding("utf8")
  process.stdin.on("data", (chunk: string) => feed(chunk))
  process.stdin.on("end", () => shutdown(0))
  process.on("SIGTERM", () => shutdown(0))
  process.on("SIGHUP", () => shutdown(0))
}

export function createHostShutdown(opts: {
  readonly stopControl: () => void
  readonly session: HeadlessSession
  readonly live: LiveStateStore
  readonly livePath: string | null
  readonly controlPath: string | null
  readonly reporter: ReturnType<typeof createDaemonReporter>
  readonly turn: HostTurnState
  readonly beforeClose?: () => void
}): (code: number) => void {
  const { stopControl, session, live, livePath, controlPath, reporter, turn } = opts
  let closing = false
  return (code: number): void => {
    if (closing) return
    closing = true
    opts.beforeClose?.()
    stopControl()
    process.stdin.pause()
    session.close()
    live.clearTimer()
    for (const path of [livePath, controlPath]) if (path) rmSync(path, { force: true })
    process.stdout.write("\x1b[?2004l")
    if (process.stdin.isTTY) process.stdin.setRawMode(false)
    const engineGone = Promise.race([
      session.done.catch(() => {}),
      new Promise<void>((resolve) => setTimeout(resolve, ENGINE_EXIT_MS)),
    ])
    void Promise.all([reporter.report("session-end", turn.sessionId, "").catch(() => {}), engineGone]).finally(() => {
      reporter.close()
      process.exit(code)
    })
  }
}
