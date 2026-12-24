import path from "node:path"
import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import {
  type ConversationCutter,
  type JsonlRecord,
  inFolder,
  pointAt,
  readWhole,
  recordAt,
  recordsWith,
  saveBeside,
  timeOrderedId,
  wholeRecords,
} from "../../history/conversation-cut.ts"
import { parseJsonl } from "./history-parse.ts"

const TURN_START = '"task_started"'

function turnStarts(raw: Buffer): JsonlRecord[] {
  return [...recordsWith(raw, TURN_START)].filter(
    ({ value }) => value.type === "event_msg" && isObject(value.payload) && value.payload.type === "task_started",
  )
}

export function codexCutter(fileOf: (sessionId: string) => Promise<string | undefined>): ConversationCutter {
  return {
    async find(sessionId, ref) {
      const file = await fileOf(sessionId)
      if (!file) return null
      const raw = await readWhole(file)
      const turns = turnStarts(raw)
      const i = turns.findIndex(({ value }) => isObject(value.payload) && value.payload.turn_id === ref.split("/")[0])
      const turn = turns[i]
      if (!turn) return null
      const messages = parseJsonl(raw.toString("utf8", turn.start, turns[i + 1]?.start), sessionId)
      if (messages.find((m) => m.ref)?.ref !== ref) return null
      const meta = recordAt(raw, 0)?.value.payload
      const forked = isObject(meta) && isObject(meta.history_base)
      return pointAt(messages, ref, i > 0 || forked ? raw.subarray(0, turn.start) : null)
    },
    whole: async (sessionId) => wholeRecords(await fileOf(sessionId)),
    async save(sessionId, keep, folder) {
      const file = await fileOf(sessionId)
      const head = recordAt(keep, 0)
      if (!file || head?.value.type !== "session_meta" || !isObject(head.value.payload))
        throw new Error("the conversation's transcript is not one Rove can copy")
      const now = new Date()
      const id = timeOrderedId(now.getTime())
      const meta = {
        ...head.value,
        timestamp: now.toISOString(),
        payload: { ...head.value.payload, id, session_id: id, timestamp: now.toISOString() },
      }
      const stamp = now.toISOString().slice(0, 19).replaceAll(":", "-")
      const copy = Buffer.concat([Buffer.from(`${JSON.stringify(meta)}\n`), keep.subarray(head.end)])
      await saveBeside(file, path.join(path.dirname(file), `rollout-${stamp}-${id}.jsonl`), inFolder(copy, folder))
      return id
    },
  }
}
