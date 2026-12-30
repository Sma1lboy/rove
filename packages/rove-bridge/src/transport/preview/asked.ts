import { hostname } from "node:os"
import { siteOf } from "@sma1lboy/rove-core/lib/pure/preview/lan-address.ts"
import { BridgeError, type Request, optBool, optInt, optStr } from "../protocol.ts"
import type { FarPorts } from "./far-ports.ts"
import { placeOfSite } from "./place.ts"

export function placeAsked(far: FarPorts | undefined, a: Request["args"]): number {
  const port = optInt(a, "port", 1, 65535)
  if (port === undefined) throw new BridgeError("BAD_ARGS", "port must be an integer in 1..65535")
  const taskId = optStr(a, "taskId")
  const machine = far && taskId !== undefined ? far.machineFor(taskId, optStr(a, "machine")) : null
  const host = optStr(a, "host") ?? "localhost"
  const url = `${optBool(a, "tls") ? "https" : "http"}://${host}:${port}`
  const site = /^[\w.-]+$/.test(host) ? siteOf(url, machine ? undefined : hostname()) : null
  if (!site) throw new BridgeError("ADDRESS_REFUSED", `${host} is not on this computer or its network`)
  return placeOfSite(machine, site)
}
