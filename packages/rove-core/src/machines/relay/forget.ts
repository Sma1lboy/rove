import { type MachineEntry, removeMachine } from "../registry.ts"
import { RelayLink } from "./link.ts"
import { readLink, removeLink } from "./store.ts"

export interface ForgottenRelay {
  readonly toldHost: boolean
  readonly keyKept?: string
}

export async function forgetRelayMachine(entry: MachineEntry): Promise<ForgottenRelay> {
  const id = entry.relay?.id ?? ""
  const creds = readLink(id)
  let toldHost = false
  if (creds) {
    const link = new RelayLink(creds.server, creds.secret)
    toldHost = await link.forget().catch(() => false)
    link.close()
  }
  try {
    removeLink(id)
  } catch (err) {
    return { toldHost, keyKept: err instanceof Error ? err.message : String(err) }
  }
  removeMachine(entry.alias)
  return { toldHost }
}
