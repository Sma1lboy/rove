interface Detacher {
  request(op: string, args: Record<string, unknown>): Promise<unknown>
}
interface Held {
  readonly holders: Set<object>
  attached: boolean
}

const clients = new WeakMap<object, Map<string, Held>>()

export const streamHeld = (client: object, stream: string): boolean =>
  (clients.get(client)?.get(stream)?.holders.size ?? 0) > 0

export function holdStream(client: Detacher, stream: string) {
  const me = {}
  let streams = clients.get(client)
  if (!streams) {
    streams = new Map()
    clients.set(client, streams)
  }
  const held = streams
  const detach = () => void client.request("term.detach", { stream }).catch(() => {})
  const drop = (): Held | null => {
    const at = held.get(stream)
    if (!at?.holders.delete(me) || at.holders.size > 0) return null
    held.delete(stream)
    return at
  }
  return {
    hold() {
      const at = held.get(stream) ?? { holders: new Set(), attached: false }
      at.holders.add(me)
      held.set(stream, at)
    },
    markAttached() {
      const at = held.get(stream)
      if (at) at.attached = true
      else detach()
    },
    lapse() {
      drop()
    },
    release() {
      if (drop()?.attached) detach()
    },
  }
}

export type StreamHold = ReturnType<typeof holdStream>
