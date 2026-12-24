import { type BridgeClient, BridgeRequestError } from "../bridge.ts"
import {
  type RawMessage,
  type ReadReply,
  type Transcript,
  type TranscriptUpdateEvent,
  addPage,
  isTranscriptUpdateEvent,
} from "./transcript-data.ts"

export const TRANSCRIPT_PAGE = 50
const CATCH_UP_PAGES = 4
const GONE = new Set(["TASK_NOT_FOUND", "NOT_FOUND", "FORBIDDEN", "BAD_ARGS", "UNKNOWN_OP", "UNKNOWN_MACHINE"])
const RETRY_MS = [500, 1000, 2000, 4000, 8000]
const RETRY_SLOW_MS = 15_000

export type TranscriptTarget = { taskId: string; tab?: string; session?: string }
export type ReadPage = (args: Record<string, unknown>) => Promise<ReadReply>

export const codeOf = (err: unknown): string => (err instanceof BridgeRequestError ? err.code : "")

export function whenOpen(client: BridgeClient): Promise<void> {
  return new Promise((resolve) => {
    let off: (() => void) | null = null
    let done = false
    off = client.onOpen(() => {
      done = true
      off?.()
      resolve()
    })
    if (done) off()
  })
}

export interface RetryOpts<T> {
  readonly read: () => Promise<T>
  readonly whenOpen: () => Promise<void>
  readonly alive: () => boolean
  readonly shown: () => boolean
  readonly onStuck: (err: unknown, gone: boolean) => void
  readonly sleep?: (ms: number) => Promise<void>
}

export async function readUntilLoaded<T>(opts: RetryOpts<T>): Promise<T | null> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  for (let failures = 0; opts.alive(); ) {
    try {
      return await opts.read()
    } catch (err) {
      if (!opts.alive()) return null
      const code = codeOf(err)
      if (GONE.has(code)) {
        opts.onStuck(err, true)
        return null
      }
      if (code === "NOT_CONNECTED") {
        await opts.whenOpen()
        continue
      }
      if (failures >= RETRY_MS.length && !opts.shown()) opts.onStuck(err, false)
      await sleep(RETRY_MS[failures++] ?? RETRY_SLOW_MS)
    }
  }
  return null
}

export async function fetchCatchUpPages(
  read: ReadPage,
  cursor: string,
  alive: () => boolean,
): Promise<ReadReply[] | null> {
  const news: ReadReply[] = []
  for (let from: string | null = cursor; from; ) {
    const reply = await read({ cursor: from, source: "history" })
    if (!alive()) return null
    news.push(reply)
    const more = (reply.history?.messages?.length ?? 0) >= TRANSCRIPT_PAGE || reply.history?.limited === true
    if (more && news.length >= CATCH_UP_PAGES) throw new Error("too far behind")
    from = more ? (reply.cursor ?? null) : null
  }
  return news
}

export async function fetchAllOlderPages(
  read: ReadPage,
  startOlder: string,
  initial: Transcript,
  alive: () => boolean,
): Promise<{ pages: { messages: readonly RawMessage[]; firstIndex: number }[]; transcript: Transcript } | null> {
  const collected: { messages: readonly RawMessage[]; firstIndex: number }[] = []
  for (let older: string | null = startOlder; older && alive(); ) {
    const reply = await read({ cursor: older, source: "history" })
    const page = { messages: reply.history?.messages ?? [], firstIndex: reply.history?.firstIndex ?? 0 }
    collected.push(page)
    older = reply.olderCursor ?? null
  }
  if (!alive()) return null
  const transcript = collected.reduce((all, page) => addPage(all, page.messages, page.firstIndex), initial)
  return { pages: collected, transcript }
}

export function subscribeTranscript(
  client: Pick<BridgeClient, "request" | "on" | "onOpen">,
  target: TranscriptTarget,
  cursor: () => string | null,
  update: (event: TranscriptUpdateEvent) => void,
  streaming: (value: boolean) => void,
) {
  let disposed = false
  let requested = false
  const offEvent = client.on("transcript.update", (data) => {
    if (!disposed && isTranscriptUpdateEvent(data) && data.taskId === target.taskId && data.tab === target.tab)
      update(data)
  })
  const offOpen = client.onOpen(() => {
    requested = true
    const from = cursor()
    void client
      .request<{ streaming?: boolean }>("transcript.subscribe", { ...target, ...(from ? { cursor: from } : {}) })
      .then(
        (res) => {
          if (!disposed) streaming(res?.streaming === true)
        },
        () => {
          if (!disposed) streaming(false)
        },
      )
  })
  return () => {
    disposed = true
    offEvent()
    offOpen()
    if (requested) void client.request("transcript.unsubscribe", target).catch(() => {})
  }
}
