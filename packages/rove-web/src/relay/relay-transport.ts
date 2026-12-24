export interface RelayStreamInit {
  readonly method?: string
  readonly headers?: Record<string, string>
  readonly body?: string | Uint8Array
  readonly signal?: AbortSignal
  readonly onHeaders?: (status: number, headers: Record<string, string>) => void
  readonly onChunk?: (chunk: Uint8Array) => void
}

export interface RelayProxySocket {
  onmessage: ((data: string | Uint8Array) => void) | null
  onclose: (() => void) | null
  send(data: string | Uint8Array): void
  close(): void
}

export interface RelayTransport {
  readonly direct?: boolean
  readonly fetch: (path: string, init?: RequestInit) => Promise<Response>
  readonly WebSocket: new (url: string, protocols: string[]) => WebSocket
  readonly fetchStream?: (path: string, init: RelayStreamInit) => Promise<void>
  readonly openProxySocket?: (path: string) => Promise<RelayProxySocket>
  readonly lateFile?: (url: string) => Promise<string>
}

const relay = Reflect.get(globalThis, "__roveRelay") as RelayTransport | undefined
export const relayed = relay !== undefined && !relay.direct

export function relayTransportInstance(): RelayTransport | undefined {
  return relay
}

export function bridgeFetch(path: string, init?: RequestInit): Promise<Response> {
  return relay ? relay.fetch(path, init) : fetch(path, init)
}

export async function bridgeScriptUrl(path: string): Promise<string> {
  if (!relay) return path
  const res = await relay.fetch(path)
  if (!res.ok) return path
  return URL.createObjectURL(new Blob([await res.arrayBuffer()], { type: "text/javascript" }))
}

export const lateFile = (url: string): Promise<string> => relay?.lateFile?.(url) ?? Promise.resolve(url)

export function openBridgeSocket(url: string, protocols: string[]): WebSocket {
  return relay ? new relay.WebSocket(url, protocols) : new WebSocket(url, protocols)
}
