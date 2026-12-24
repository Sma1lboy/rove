import type { ChannelName, ChannelPayloads } from "../contracts/protocol.ts"

export interface ChannelEvent<C extends ChannelName = ChannelName> {
  readonly channel: C
  readonly payload: ChannelPayloads[C]
}

const PASSING: ReadonlySet<ChannelName> = new Set([
  "space.data",
  "space.sessions",
  "space.runs",
  "space.check",
  "space.ask",
])

export class DaemonEventBus {
  private readonly last = new Map<ChannelName, unknown>()
  private readonly sinks = new Set<(event: ChannelEvent) => void>()

  publish<C extends ChannelName>(channel: C, payload: ChannelPayloads[C]): void {
    if (!PASSING.has(channel)) this.last.set(channel, payload)
    const event = { channel, payload } as ChannelEvent
    for (const sink of this.sinks) sink(event)
  }

  latest<C extends ChannelName>(channel: C): ChannelPayloads[C] | undefined {
    return this.last.get(channel) as ChannelPayloads[C] | undefined
  }

  snapshot(): ChannelEvent[] {
    return [...this.last].map(([channel, payload]) => ({ channel, payload }) as ChannelEvent)
  }

  onPublish(sink: (event: ChannelEvent) => void): () => void {
    this.sinks.add(sink)
    return () => {
      this.sinks.delete(sink)
    }
  }
}
