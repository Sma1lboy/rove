import { readFile, rm } from "node:fs/promises"
import { serialized, writeJsonAtomic } from "../../infra/json-file.ts"

export interface InboxMessage {
  readonly id: string
  readonly from: string
  readonly at: string
  readonly text: string
  readonly images?: readonly string[]
  readonly icon?: string
  readonly channel?: InboxChannelRef
  readonly ambiguous?: true
}

export interface InboxChannelRef {
  readonly id: string
  readonly createdAt: string
}

export interface InboxChannelLike extends InboxChannelRef {
  readonly name: string
  readonly renamed?: true
}

const legacyNamed = (m: InboxMessage, channels: readonly InboxChannelLike[]) =>
  channels.filter((c) => !c.renamed && c.name === m.from && c.createdAt <= m.at)

export function channelOf(m: InboxMessage, channels: readonly InboxChannelLike[]): InboxChannelLike | null {
  if (m.channel) return channels.find((c) => c.id === m.channel?.id && c.createdAt === m.channel.createdAt) ?? null
  if (m.ambiguous) return null
  const named = legacyNamed(m, channels)
  return named.length === 1 ? (named[0] ?? null) : null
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

  async threadsOf(channel: InboxChannelLike, channels: readonly InboxChannelLike[]): Promise<string[]> {
    return (await this.threadsByChannel(channels)).get(channel) ?? []
  }

  async threadsByChannel<C extends InboxChannelLike>(channels: readonly C[]): Promise<Map<C, string[]>> {
    const by = new Map<C, string[]>()
    for (const m of await this.#list()) {
      const owner = channelOf(m, channels) as C | null
      if (!owner) continue
      const ids = by.get(owner) ?? []
      if (!ids.includes(m.id)) ids.push(m.id)
      by.set(owner, ids)
    }
    return by
  }

  async renamedThreads(channels: readonly InboxChannelLike[]): Promise<Record<string, { was: string; now: string }>> {
    const first = new Map<string, InboxMessage>()
    for (const m of await this.#list()) first.set(m.id, m)
    const out: Record<string, { was: string; now: string }> = {}
    for (const [id, m] of first) {
      const owner = channelOf(m, channels)
      if (owner && owner.name !== m.from) out[id] = { was: m.from, now: owner.name }
    }
    return out
  }

  async threadsOnlyFrom(
    channels: readonly InboxChannelLike[],
    keep: (channel: InboxChannelLike) => boolean,
  ): Promise<string[]> {
    const ok = new Map<string, boolean>()
    for (const m of await this.#list()) {
      const owner = channelOf(m, channels)
      ok.set(m.id, (ok.get(m.id) ?? true) && !!owner && keep(owner) && m.at >= owner.createdAt)
    }
    return [...ok].filter(([, all]) => all).map(([id]) => id)
  }

  settleLegacy(channel: InboxChannelLike, channels: readonly InboxChannelLike[]): Promise<void> {
    return serialized(this.path, async () => {
      const all = await this.#list()
      let changed = false
      const next = all.map((m): InboxMessage => {
        if (m.channel || m.ambiguous) return m
        const named = legacyNamed(m, channels)
        if (!named.includes(channel)) return m
        changed = true
        return named.length === 1
          ? { ...m, channel: { id: channel.id, createdAt: channel.createdAt } }
          : { ...m, ambiguous: true }
      })
      if (changed) await writeJsonAtomic(this.path, next, { mode: 0o600 })
    })
  }

  add(message: Omit<InboxMessage, "at">): Promise<void> {
    return serialized(this.path, async () => {
      const all = [{ ...message, at: new Date().toISOString() }, ...(await this.#list())]
      await writeJsonAtomic(this.path, all.slice(0, KEPT), { mode: 0o600 })
      for (const path of all.slice(KEPT).flatMap((m) => m.images ?? [])) await rm(path, { force: true })
    })
  }
}
