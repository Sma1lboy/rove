import { randomUUID } from "node:crypto"
import path from "node:path"
import {
  type ConversationCutter,
  type JsonlRecord,
  pointAt,
  readWhole,
  recordAt,
  recordsWith,
  saveBeside,
} from "../../history/conversation-cut.ts"
import { parseJsonl } from "./history-parse.ts"

function byUuid(raw: Buffer, uuid: string): JsonlRecord | undefined {
  for (const record of recordsWith(raw, `"uuid":"${uuid}"`)) if (record.value.uuid === uuid) return record
}

function endsInConversation(raw: Buffer, end: number): boolean {
  for (let at = end; at > 0; ) {
    const record = recordAt(raw, at - 1)
    if (record && (record.value.type === "assistant" || record.value.type === "user")) return true
    at = raw.lastIndexOf(10, at - 2) + 1
  }
  return false
}

export function claudeCutter(fileOf: (sessionId: string) => Promise<string | undefined>): ConversationCutter {
  return {
    async find(sessionId, ref) {
      const file = await fileOf(sessionId)
      if (!file) return null
      const raw = await readWhole(file)
      const target = byUuid(raw, ref)
      if (!target) return null
      const parent = target.value.parentUuid
      const before = typeof parent === "string" ? byUuid(raw, parent) : undefined
      const end = before && before.start < target.start ? before.end : target.start
      const keep = endsInConversation(raw, end) ? raw.subarray(0, end) : null
      return pointAt(parseJsonl(raw.toString("utf8", target.start, target.end), sessionId), ref, keep)
    },
    async save(sessionId, keep) {
      const file = await fileOf(sessionId)
      if (!file) throw new Error("the conversation's transcript is gone")
      const id = randomUUID()
      const copy = Buffer.from(keep)
      const own = `"sessionId":"${sessionId}"`
      for (let at = copy.indexOf(own); at >= 0; at = copy.indexOf(own, at + own.length))
        copy.write(id, at + own.length - 1 - sessionId.length)
      await saveBeside(file, path.join(path.dirname(file), `${id}.jsonl`), copy)
      return id
    },
  }
}
