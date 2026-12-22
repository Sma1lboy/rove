import type { BridgeClient } from "../bridge.ts"

const READ_MS = 4000
const QUIET_TICKS = 15

export function readPaneEnginesOnOutput(
  client: Pick<BridgeClient, "on">,
  sideStreamPrefix: string,
  read: () => void,
): () => void {
  let spoke = true
  let quiet = 0
  const heard = (raw: unknown) => {
    const stream = (raw as { stream?: unknown } | null)?.stream
    if (typeof stream === "string" && stream.startsWith(sideStreamPrefix)) spoke = true
  }
  const offs = ["term.data", "term.reset"].map((event) => client.on(event, heard))
  const timer = setInterval(() => {
    if (typeof document !== "undefined" && document.hidden) return
    quiet++
    if (!spoke && quiet < QUIET_TICKS) return
    spoke = false
    quiet = 0
    read()
  }, READ_MS)
  return () => {
    clearInterval(timer)
    for (const off of offs) off()
  }
}
