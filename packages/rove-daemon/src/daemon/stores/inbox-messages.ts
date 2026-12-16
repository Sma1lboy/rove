import { readFile, rm } from "node:fs/promises"
import { serialized, writeJsonAtomic } from "../infra/json-file.ts"

export interface InboxMessage {
  readonly id: string
  readonly from: string
  readonly at: string
  readonly text: string
  readonly images?: readonly string[]
}

const KEPT = 100

export class InboxMessageStore {
  constructor(readonly path: string) {}

  async #list(): Promise<InboxMessage[]> {
    try {
      const raw: unknown = JSON.parse(await readFile(this.path, "utf8"))
      if (!Array.isArray(raw)) return []
      return (raw as InboxMessage[]).map((m) =>
        m.images ? { ...m, images: m.images.filter((path) => typeof path === "string") } : m,
      )
    } catch {
      return []
    }
  }

  async thread(id: string): Promise<InboxMessage[]> {
    return (await this.#list()).filter((m) => m.id === id).reverse()
  }

  async threadsFrom(from: string): Promise<string[]> {
    return [...new Set((await this.#list()).filter((m) => m.from === from).map((m) => m.id))]
  }

  async threadsOnlyFrom(since: ReadonlyMap<string, string>): Promise<string[]> {
    const ok = new Map<string, boolean>()
    for (const m of await this.#list()) {
      const from = since.get(m.from)
      ok.set(m.id, (ok.get(m.id) ?? true) && from !== undefined && m.at >= from)
    }
    return [...ok].filter(([, all]) => all).map(([id]) => id)
  }

  add(message: Omit<InboxMessage, "at">): Promise<void> {
    return serialized(this.path, async () => {
      const all = [{ ...message, at: new Date().toISOString() }, ...(await this.#list())]
      await writeJsonAtomic(this.path, all.slice(0, KEPT), { mode: 0o600 })
      for (const path of all.slice(KEPT).flatMap((m) => m.images ?? [])) await rm(path, { force: true })
    })
  }
}
