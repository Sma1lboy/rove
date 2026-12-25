import { BridgeError } from "../../transport/protocol.ts"

const TYPISTS_MAX = 512
const written = new Map<string, number>()

export function claimInput(from: string | undefined, seq: number | undefined, again: boolean): (() => void) | "done" {
  if (from === undefined || seq === undefined) return () => {}
  const last = written.get(from)
  if (last !== undefined && seq <= last) return "done"
  if (again && last === undefined)
    throw new BridgeError("UNCONFIRMED", "these keys may or may not have reached the terminal")
  written.delete(from)
  written.set(from, seq)
  for (const oldest of written.keys()) {
    if (written.size <= TYPISTS_MAX) break
    written.delete(oldest)
  }
  return () => {
    if (written.get(from) !== seq) return
    if (last === undefined) written.delete(from)
    else written.set(from, last)
  }
}
