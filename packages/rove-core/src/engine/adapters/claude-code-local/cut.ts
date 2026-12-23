import { randomUUID } from "node:crypto"
import path from "node:path"
import {
  type ConversationCutter,
  type JsonlRecord,
  inFolder,
  pointAt,
  readWhole,
  recordAt,
  recordsWith,
  saveBeside,
  wholeRecords,
} from "../../history/conversation-cut.ts"
import { parseJsonl } from "./history-parse.ts"
import { encodeCwd } from "./history.ts"

function byUuid(raw: Buffer, uuid: string): JsonlRecord | undefined {
  for (const record of recordsWith(raw, `"uuid":"${uuid}"`)) if (record.value.uuid === uuid) return record
}

function lastSaid(raw: Buffer, end: number): number {
  for (let at = end; at > 0; ) {
    const record = recordAt(raw, at - 1)
    if (record && (record.value.type === "assistant" || record.value.type === "user")) return record.end
    at = raw.lastIndexOf(10, at - 2) + 1
  }
  return 0
}

export function claudeCutter(fileOf: (sessionId: string) => Promise<string | undefined>): ConversationCutter {
  return {
    async find(sessionId, ref, after) {
      const file = await fileOf(sessionId)
      if (!file) return null
      const raw = await readWhole(file)
      const target = byUuid(raw, ref)
      if (!target) return null
      const parent = target.value.parentUuid
      const before = typeof parent === "string" ? byUuid(raw, parent) : undefined
      const parted = before && before.start < target.start ? before.end : target.start
      const wanted = after === undefined ? undefined : byUuid(raw, after)
      const end = wanted && wanted.start >= parted ? lastSaid(raw, target.start) : parted
      const keep = lastSaid(raw, end) > 0 ? raw.subarray(0, end) : null
      return pointAt(parseJsonl(raw.toString("utf8", target.start, target.end), sessionId), ref, keep)
    },
    whole: async (sessionId) => wholeRecords(await fileOf(sessionId)),
    async save(sessionId, keep, folder) {
      const file = await fileOf(sessionId)
      if (!file) throw new Error("the conversation's transcript is gone")
      const id = randomUUID()
      if (sessionId.length !== id.length) throw new Error("the conversation's id is not one Rove can copy")
      const copy = Buffer.from(keep)
      const own = `"sessionId":"${sessionId}"`
      for (let at = copy.indexOf(own); at >= 0; at = copy.indexOf(own, at + own.length))
        copy.write(id, at + own.length - 1 - sessionId.length)
      const dir = folder ? path.join(path.dirname(path.dirname(file)), encodeCwd(folder.cwd)) : path.dirname(file)
      await saveBeside(file, path.join(dir, `${id}.jsonl`), inFolder(copy, folder))
      return id
    },
  }
}
