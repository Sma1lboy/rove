import { readFileSync } from "node:fs"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { roveStateDir } from "@sma1lboy/rove-core/env.ts"
import { BridgeError } from "../protocol.ts"
import { flag, sendReason, tabId, taskId } from "./args.ts"
import type { Args, BridgeApi, OpContext, OpTable } from "./types.ts"

const MAX_WAV_HEX = 5 * 1024 * 1024
const TIMEOUT_MS = 120_000
const HEX = /^[0-9a-f]+$/
const CONVERSATION_CHARS = 20_000
const CONVERSATION_MS = 1500

export function voiceDir(): string {
  return process.env.ROVE_VOICE_HOME || join(roveStateDir(), "voice")
}

export function voicePort(): number {
  const raw = Number(process.env.ROVE_VOICE_PORT || "")
  return Number.isInteger(raw) && raw > 0 && raw < 65_536 ? raw : 8791
}

function voiceToken(): string | null {
  try {
    return readFileSync(join(voiceDir(), "token"), "utf8").trim() || null
  } catch {
    return null
  }
}

export interface VoiceHealth {
  readonly up: boolean
  readonly ready: boolean
  readonly model: string | null
  readonly warmMs: number | null
  readonly error: string | null
}

interface VoiceTranscript {
  readonly text: string
  readonly raw: string
  readonly language: string | null
  readonly seconds: number
  readonly ms: number
  readonly reason?: string
}

interface LearnedTerm {
  readonly term: string
  readonly spoken: string
  readonly created: boolean
  readonly newForm: boolean
  readonly renamed?: string
}

const MAX_LEARN_CHARS = 8000
const MAX_SPANS = 16

function text(value: unknown, name: string): string {
  if (typeof value !== "string") throw new BridgeError("BAD_ARGS", `${name} must be text`)
  if (value.length > MAX_LEARN_CHARS) throw new BridgeError("BAD_ARGS", `${name} is longer than a message`)
  return value
}

const isSpan = (value: unknown): value is [number, number] =>
  Array.isArray(value) &&
  value.length === 2 &&
  Number.isInteger(value[0]) &&
  Number.isInteger(value[1]) &&
  value[0] >= 0 &&
  value[0] < value[1]

const isLearned = (value: unknown): value is LearnedTerm =>
  typeof value === "object" &&
  value !== null &&
  "term" in value &&
  typeof value.term === "string" &&
  "spoken" in value &&
  typeof value.spoken === "string"

const DOWN: VoiceHealth = { up: false, ready: false, model: null, warmMs: null, error: null }

export async function voiceHealth(): Promise<VoiceHealth> {
  try {
    const res = await fetch(`http://127.0.0.1:${voicePort()}/health`, { signal: AbortSignal.timeout(2000) })
    if (!res.ok) return DOWN
    const body = (await res.json()) as { ready?: boolean; model?: string; warm_ms?: number | null; error?: string }
    return {
      up: true,
      ready: body.ready === true,
      model: body.model ?? null,
      warmMs: body.warm_ms ?? null,
      error: body.error ?? null,
    }
  } catch {
    return DOWN
  }
}

async function post(path: string, payload?: unknown, revive = true): Promise<Record<string, unknown>> {
  const token = voiceToken()
  if (!token) throw new BridgeError("VOICE_DOWN", "the voice sidecar has never run on this host")
  let res: Response
  try {
    res = await fetch(`http://127.0.0.1:${voicePort()}${path}`, {
      method: payload === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", "x-voice-token": token },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    if (revive && (await (await import("./voice-setup.ts")).reviveSidecar())) return post(path, payload, false)
    throw new BridgeError("VOICE_DOWN", "the voice sidecar is not answering on this host")
  }
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    throw new BridgeError("VOICE_FAILED", String(body.error ?? `sidecar answered ${res.status}`))
  }
  return body
}

interface OutputReply {
  readonly history?: { readonly messages?: readonly { readonly blocks?: readonly Record<string, unknown>[] }[] }
  readonly terminal?: { readonly tail?: readonly string[] }
}

function conversationText(reply: OutputReply): string {
  const lines: string[] = []
  for (const message of reply.history?.messages ?? []) {
    for (const block of message.blocks ?? []) {
      if (typeof block.text === "string") lines.push(block.text)
      else if (block.input !== undefined) lines.push(JSON.stringify(block.input).slice(0, 1000))
    }
  }
  lines.push(...(reply.terminal?.tail ?? []))
  return lines.join("\n").slice(-CONVERSATION_CHARS)
}

async function conversation(a: Args, api: BridgeApi): Promise<string | undefined> {
  if (a.taskId === undefined) return undefined
  const argv = [flag("task-id", taskId(a)), flag("limit", 30)]
  if (a.tabId !== undefined) argv.push(flag("tab", tabId(a)))
  const stop = new AbortController()
  const late = sleep(CONVERSATION_MS, null, { signal: stop.signal }).catch(() => null)
  try {
    const reply = await Promise.race([api.verb<OutputReply>("read-output", argv), late])
    return reply ? conversationText(reply) : undefined
  } catch {
    return undefined
  } finally {
    stop.abort()
  }
}

const SESSION = /^[A-Za-z0-9_-]{1,64}$/

function draftText(value: unknown): string | undefined {
  if (value !== undefined && typeof value !== "string") throw new BridgeError("BAD_ARGS", "context must be text")
  return typeof value === "string" ? value.slice(-400) : undefined
}

function transcript(body: Record<string, unknown>): VoiceTranscript {
  return {
    text: String(body.text ?? ""),
    raw: String(body.raw ?? ""),
    language: typeof body.language === "string" ? body.language : null,
    seconds: Number(body.seconds ?? 0),
    ms: Number(body.ms ?? 0),
    ...(typeof body.reason === "string" && body.reason ? { reason: body.reason } : {}),
  }
}

function wavArg(a: Args): string {
  const wav = a.wav
  if (typeof wav !== "string" || wav.length === 0) throw new BridgeError("BAD_ARGS", "wav is empty")
  if (wav.length > MAX_WAV_HEX) throw new BridgeError("BAD_ARGS", "wav is longer than a dictation")
  if (!HEX.test(wav)) throw new BridgeError("BAD_ARGS", "wav must be lowercase hex")
  return wav
}

function sessionArg(a: Args): string {
  const session = a.session
  if (typeof session !== "string" || !SESSION.test(session)) throw new BridgeError("BAD_ARGS", "session is not an id")
  return session
}

function chunkArgs(a: Args): { session: string; seq: number; pcm: string } {
  const session = sessionArg(a)
  const seq = a.seq
  if (!Number.isInteger(seq) || (seq as number) < 0) throw new BridgeError("BAD_ARGS", "seq must count from 0")
  const pcm = typeof a.pcm === "string" ? a.pcm : ""
  if (pcm.length > MAX_WAV_HEX) throw new BridgeError("BAD_ARGS", "chunk is longer than a dictation")
  if (pcm !== "" && !HEX.test(pcm)) throw new BridgeError("BAD_ARGS", "pcm must be lowercase hex")
  return { session, seq: seq as number, pcm }
}

const language = (a: Args) => (a.language === "zh" || a.language === "en" ? a.language : undefined)

const taken = new Set<string>()
const TAKEN_MAX = 500
const PREFIX_MAX = 100_000

const PROGRESS_MS = 300

function watchProgress(session: string, onStage: (stage: string, text: string) => void): () => void {
  let seen = ""
  let stopped = false
  const tick = async () => {
    if (stopped) return
    const now = await post(`/progress?session=${encodeURIComponent(session)}`, undefined, false).catch(() => null)
    if (!now || stopped) return
    if (typeof now.stage === "string" && now.stage !== seen) {
      seen = now.stage
      onStage(now.stage, String(now.text ?? ""))
    }
    timer = setTimeout(tick, PROGRESS_MS)
  }
  let timer = setTimeout(tick, PROGRESS_MS)
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}

async function sendTake(a: Args, { api, notify }: OpContext, prefix: string): Promise<void> {
  let said = ""
  const stage = (name: string, text?: string) => notify?.("voice.stage", { ...target(a), stage: name, text })
  try {
    stage("recognizing")
    const whole = a.wav !== undefined
    const vocabulary =
      whole || a.seq === 0
        ? { context: draftText(a.context), conversation: await conversation(a, api), language: language(a) }
        : {}
    const stop = watchProgress(String(a.session), stage)
    const body = await (whole
      ? post("/transcribe", { wav: a.wav, session: a.session, ...vocabulary })
      : post("/stream", { ...chunkArgs(a), final: true, ...vocabulary })
    ).finally(stop)
    said = transcript(body).text.trim()
    if (!said) {
      notify?.("voice.sendFailed", { ...target(a), text: "", prefix, reason: "nothing was heard" })
      return
    }
    stage("typing", said)
    const argv = [flag("task-id", taskId(a)), "--plain", flag("prompt", prefix ? `${prefix} ${said}` : said)]
    if (a.tabId !== undefined && a.tabId !== null) argv.push(flag("tab", tabId(a)))
    const res = await api.verb<{ delivered?: boolean; queued?: boolean; reason?: unknown; targetDetail?: unknown }>(
      "send",
      argv,
    )
    if (res.delivered !== true && res.queued !== true) {
      throw new Error(sendReason(res.targetDetail ?? res.reason) ?? "not confirmed")
    }
    notify?.("voice.sent", target(a))
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err)
    console.error(`[rove-bridge] voice.send task=${String(a.taskId)} failed: ${reason}`)
    notify?.("voice.sendFailed", { ...target(a), text: said, prefix, reason })
  }
}

const target = (a: Args) => ({ taskId: a.taskId, tabId: a.tabId ?? null, session: a.session })

export const voiceOps: OpTable = {
  "voice.transcribe": {
    kind: "read",
    destructive: false,
    wraps: "rove api read-output (vocabulary) + POST :8791/transcribe of scripts/voice/asr_server.py",
    async run(a: Args, { api }) {
      const body = await post("/transcribe", {
        wav: wavArg(a),
        context: draftText(a.context),
        conversation: await conversation(a, api),
        language: language(a),
      })
      return transcript(body)
    },
  },
  "voice.stream": {
    kind: "read",
    destructive: false,
    wraps:
      "POST :8791/stream of scripts/voice/asr_server.py (live.py): one chunk of a held take; the first reads the vocabulary like voice.transcribe",
    async run(a: Args, { api }) {
      const chunk = chunkArgs(a)
      const body = await post("/stream", {
        ...chunk,
        final: a.final === true,
        ...(chunk.seq === 0
          ? { context: draftText(a.context), conversation: await conversation(a, api), language: language(a) }
          : {}),
      })
      if (a.final === true) return transcript(body)
      const partial = body.partial
      return { partial: typeof partial === "string" ? partial : null }
    },
  },
  "voice.send": {
    kind: "write",
    destructive: false,
    wraps:
      "voice.transcribe (`wav`) or the last chunk of voice.stream (`seq` + `pcm`), then rove api send --plain, as tab.send; answers before either, then the requester gets the event `voice.sent`, or `voice.sendFailed` on a failure; `voice.stage` events (recognizing, polishing with the recognized text, typing with the final text) mark the way",
    async run(a: Args, ctx) {
      taskId(a)
      if (a.tabId !== undefined && a.tabId !== null) tabId(a)
      const prefix = a.prefix === undefined ? "" : a.prefix
      if (typeof prefix !== "string" || prefix.length > PREFIX_MAX)
        throw new BridgeError("BAD_ARGS", "prefix must be text no longer than a message")
      draftText(a.context)
      const session = sessionArg(a)
      if (a.wav !== undefined) wavArg(a)
      else chunkArgs(a)
      if (!taken.has(session)) {
        if (taken.size >= TAKEN_MAX) taken.clear()
        taken.add(session)
        void sendTake(a, ctx, prefix.trim())
      }
      return { accepted: true }
    },
  },
  "voice.takes": {
    kind: "read",
    destructive: false,
    wraps:
      "GET :8791/takes of scripts/voice/asr_server.py: the sidecar's last 30 finished takes, newest first, with the text after each stage (raw, simplified, vocab, phonetic, polish, casing); kept in the sidecar's memory only",
    async run() {
      const body = await post("/takes")
      return { takes: Array.isArray(body.takes) ? body.takes : [] }
    },
  },
  "voice.learn": {
    kind: "write",
    destructive: false,
    wraps: "POST :8791/learn of scripts/voice/asr_server.py (learn.py; writes <ROVE_HOME>/voice/vocab.json)",
    async run(a: Args) {
      const base = text(a.base, "base")
      const sent = text(a.sent, "sent")
      const spans = Array.isArray(a.spans) ? a.spans.filter(isSpan).slice(0, MAX_SPANS) : []
      if (spans.length === 0) throw new BridgeError("BAD_ARGS", "spans must list the dictated [start, end] ranges")
      const body = await post("/learn", { base, sent, spans })
      return { learned: Array.isArray(body.learned) ? body.learned.filter(isLearned) : [] }
    },
  },
  "voice.unlearn": {
    kind: "write",
    destructive: false,
    wraps: "POST :8791/unlearn of scripts/voice/asr_server.py (undoes one voice.learn)",
    async run(a: Args) {
      if (!Array.isArray(a.learned)) throw new BridgeError("BAD_ARGS", "learned must be what voice.learn returned")
      const body = await post("/unlearn", { learned: a.learned.slice(0, MAX_SPANS) })
      return { undone: Number(body.undone ?? 0) }
    },
  },
}
