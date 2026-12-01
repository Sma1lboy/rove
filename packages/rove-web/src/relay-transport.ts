export interface RelayTransport {
  readonly fetch: (path: string, init?: RequestInit) => Promise<Response>
  readonly WebSocket: new (url: string, protocols: string[]) => WebSocket
}

const relay = Reflect.get(globalThis, "__roveRelay") as RelayTransport | undefined
export const relayed = relay !== undefined

export function bridgeFetch(path: string, init?: RequestInit): Promise<Response> {
  return relay ? relay.fetch(path, init) : fetch(path, init)
}

export async function bridgeScriptUrl(path: string): Promise<string> {
  if (!relay) return path
  const res = await relay.fetch(path)
  if (!res.ok) return path
  return URL.createObjectURL(new Blob([await res.arrayBuffer()], { type: "text/javascript" }))
}

export function openBridgeSocket(url: string, protocols: string[]): WebSocket {
  return relay ? new relay.WebSocket(url, protocols) : new WebSocket(url, protocols)
}
