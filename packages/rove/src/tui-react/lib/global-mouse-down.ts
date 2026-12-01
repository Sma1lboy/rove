export interface MouseDownHost {
  onMouseDown: ((event: unknown) => void) | undefined
}

const subscribers = new Set<(event: unknown) => void>()
let installedHost: MouseDownHost | null = null

function dispatch(event: unknown): void {
  for (const handler of [...subscribers]) handler(event)
}

export function subscribeGlobalMouseDown(host: MouseDownHost, handler: (event: unknown) => void): () => void {
  subscribers.add(handler)
  if (installedHost !== host) {
    if (installedHost) installedHost.onMouseDown = undefined
    installedHost = host
    host.onMouseDown = dispatch
  }
  return () => {
    subscribers.delete(handler)
    if (subscribers.size === 0 && installedHost) {
      installedHost.onMouseDown = undefined
      installedHost = null
    }
  }
}
