import { createHash } from "node:crypto"
import type { MachineEntry } from "@sma1lboy/rove-core/machines/registry.ts"

const PORTS = 65_536
const TAGS = 2 ** 37

export const portAt = (place: number): number => place % PORTS
export const tagOf = (place: number): number => Math.floor(place / PORTS)
export const isFar = (place: number): boolean => place >= PORTS

export function machineTag({ relay, user, host, port }: MachineEntry): number {
  const address = relay ? `relay\n${relay.id}` : `ssh\n${user ?? ""}\n${host}\n${port ?? ""}`
  return 1 + (createHash("sha256").update(address).digest().readUIntBE(0, 6) % (TAGS - 1))
}

export const placeOn = (machine: MachineEntry | null, port: number): number =>
  machine ? machineTag(machine) * PORTS + port : port

export const placeLabel = (place: number): string =>
  isFar(place) ? `${portAt(place)}-${tagOf(place).toString(36)}` : String(place)

export function placeOfLabel(label: string): number | null {
  const [, port = "", tag = ""] = /^([1-9]\d{0,4})(?:-([1-9a-z][0-9a-z]{0,7}))?$/.exec(label) ?? []
  const at = Number(port)
  const far = tag ? Number.parseInt(tag, 36) : 0
  return at >= 1 && at < PORTS && far < TAGS ? far * PORTS + at : null
}
