import { startFileWatchTrigger } from "@sma1lboy/rove-daemon/daemon/automations/file-watch-trigger.ts"
import type { BridgeDeps } from "../server-types.ts"
import { startBridgeServer } from "../server.ts"
import { DirectHub, directIngressDeps } from "./hub.ts"
import { directLinkOn } from "./prompts-here.ts"

export function startDirect(opts: {
  readonly statePath: string
  readonly readState: () => Record<string, unknown>
  readonly deps: () => BridgeDeps
}): DirectHub {
  const hub = new DirectHub({
    enabled: () => directLinkOn(opts.readState()),
    ingress: () => startBridgeServer(directIngressDeps(opts.deps()), { hostname: "127.0.0.1", port: 0 }).port ?? 0,
    log: (line) => console.error(line),
  })
  startFileWatchTrigger({
    filePath: opts.statePath,
    debounceMs: 150,
    onTrigger: () => {
      if (hub.size > 0 && !hub.enabled()) hub.closeAll()
    },
    onError: () => {},
  })
  return hub
}
