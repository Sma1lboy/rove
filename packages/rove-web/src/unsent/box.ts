import type { BridgeClient } from "../bridge.ts"
import { holdDraft } from "../terminal/composer/term-drafts.ts"
import { keyAfter, leaveUnsent, unconfirmed } from "../transcript/outbox-store.ts"
import { leaveEarlierChat } from "../transcript/transcript-focus.ts"
import { dropFailed, dropSend, onceKey, recordSend } from "./log.ts"

type Args = Readonly<Record<string, unknown>>

export async function sendFromBox<T>(client: BridgeClient, box: string, op: string, args: Args): Promise<T> {
  const send = { once: onceKey(), at: Date.now(), op, args, box }
  dropFailed(box)
  if (op === "tab.send") leaveEarlierChat(String(args.taskId))
  const release = recordSend(send) ? holdDraft(box) : () => {}
  const failed = () => recordSend({ ...send, once: onceKey(), failed: true })
  let left = false
  try {
    const reply = await client.request<T>(op, { ...args, once: send.once })
    const said = reply as { delivered?: boolean; queued?: boolean } | null
    if (said?.delivered === false && !said.queued) failed()
    return reply
  } catch (err) {
    if (unconfirmed(err)) {
      if (op === "bots.groupSend") recordSend({ ...send, left: true })
      else {
        const { taskId, tabId, prompt, ask } = args as { taskId: string; tabId: string; prompt: string; ask?: string }
        leaveUnsent(taskId, tabId, {
          text: prompt,
          ask,
          at: send.at,
          once: keyAfter(err, send.once),
          failed: { unconfirmed: true },
        })
      }
      left = op === "bots.groupSend"
      return { delivered: true } as T
    }
    failed()
    throw err
  } finally {
    if (!left) dropSend(send.once)
    release()
  }
}

export function holdUploads(box: string, op: string, args: Args, files: readonly string[]): () => void {
  if (files.length === 0) return () => {}
  const once = onceKey()
  const release = recordSend({ once, at: Date.now(), op, args, box, files: files.join(", ") })
    ? holdDraft(box)
    : () => {}
  return () => {
    dropSend(once)
    release()
  }
}
