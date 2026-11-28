/**
 * The text of each external message shown as a session row (docs/ROUTINES.md § Inbox), keyed by that
 * session's task id: a notify row has no engine, so this is all it shows. One JSON file, 0600, beside the inbox's keys.
 */

import { readFile } from "node:fs/promises"
import { serialized, writeJsonAtomic } from "./json-file.ts"

export interface InboxMessage {
  /** The task id of its row. */
  readonly id: string
  /** The token's name. */
  readonly from: string
  readonly at: string
  readonly text: string
}

// ponytail: the whole file is rewritten per message (100 × 48 KB at worst), and a deleted row's text stays until it
// ages out of the 100; one file per message, dropped with its task, if either ever shows.
const KEPT = 100

export class InboxMessageStore {
  constructor(readonly path: string) {}

  async #list(): Promise<InboxMessage[]> {
    try {
      const raw: unknown = JSON.parse(await readFile(this.path, "utf8"))
      return Array.isArray(raw) ? (raw as InboxMessage[]) : []
    } catch {
      return []
    }
  }

  async get(id: string): Promise<InboxMessage | undefined> {
    return (await this.#list()).find((m) => m.id === id)
  }

  add(message: Omit<InboxMessage, "at">): Promise<void> {
    return serialized(this.path, async () => {
      const all = [{ ...message, at: new Date().toISOString() }, ...(await this.#list())]
      await writeJsonAtomic(this.path, all.slice(0, KEPT), { mode: 0o600 })
    })
  }
}
