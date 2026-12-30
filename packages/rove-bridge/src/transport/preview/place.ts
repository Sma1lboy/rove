import { createHash } from "node:crypto"
import { type Site, hostOf, originOf } from "@sma1lboy/rove-core/lib/pure/preview/lan-address.ts"
import type { MachineEntry } from "@sma1lboy/rove-core/machines/registry.ts"
import { BridgeError } from "../protocol.ts"

const PORTS = 65_536
const TAGS = 2 ** 37

export interface Spot extends Site {
  readonly machine: number
}

const sites = new Map<number, Spot>()

export const portAt = (place: number): number => place % PORTS
const tagOf = (place: number): number => Math.floor(place / PORTS)

export const spotAt = (place: number): Spot =>
  sites.get(place) ?? { machine: tagOf(place), host: "localhost", port: portAt(place), tls: false }

export const isFar = (place: number): boolean => spotAt(place).machine !== 0
export const hostAt = (place: number): string => hostOf(spotAt(place))
export const originAt = (place: number): string => originOf(spotAt(place))

export const tlsOf = (place: number) => {
  const { tls, host } = spotAt(place)
  return tls ? { tls: { rejectUnauthorized: false, ...(/[a-z]/.test(host) ? { serverName: host } : {}) } } : {}
}

const hashTag = (text: string): number => 1 + (createHash("sha256").update(text).digest().readUIntBE(0, 6) % (TAGS - 1))

const addressOf = ({ relay, user, host, port }: MachineEntry): string =>
  relay ? `relay\n${relay.id}` : `ssh\n${user ?? ""}\n${host}\n${port ?? ""}`

export const machineTag = (machine: MachineEntry): number => hashTag(addressOf(machine))

export const placeOn = (machine: MachineEntry | null, port: number): number =>
  machine ? machineTag(machine) * PORTS + port : port

export function placeOfSite(machine: MachineEntry | null, { host, port, tls }: Site): number {
  if (host === "localhost" && !tls) return placeOn(machine, port)
  const spot: Spot = { machine: machine ? machineTag(machine) : 0, host, port, tls }
  const from = machine ? addressOf(machine) : ""
  const place = hashTag(`site\n${from}\n${tls ? "https" : "http"}\n${host}`) * PORTS + port
  const held = sites.get(place)
  if (held && (held.machine !== spot.machine || held.host !== host || held.tls !== tls))
    throw new BridgeError("ADDRESS_REFUSED", `${host} and ${held.host} would share an address`)
  sites.set(place, spot)
  return place
}

export const placeLabel = (place: number): string =>
  place < PORTS ? String(place) : `${portAt(place)}-${tagOf(place).toString(36)}`

export function placeOfLabel(label: string): number | null {
  const [, port = "", tag = ""] = /^([1-9]\d{0,4})(?:-([1-9a-z][0-9a-z]{0,7}))?$/.exec(label) ?? []
  const at = Number(port)
  const far = tag ? Number.parseInt(tag, 36) : 0
  return at >= 1 && at < PORTS && far < TAGS ? far * PORTS + at : null
}
