import { sha256 } from "@noble/hashes/sha2.js"
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js"
import { currentComputer, openComputer, savedComputers } from "./computers.ts"

const TRIED_KEY = "rove.web.linkedComputer"

const idOf = (code: string): string => bytesToHex(sha256(utf8ToBytes(code))).slice(0, 12)

export function computerOfLink(relayed: boolean): "here" | "switching" | "unknown" {
  const url = new URL(window.location.href)
  const on = url.searchParams.get("on")
  const current = relayed ? currentComputer() : null
  if (!on || !current || !url.searchParams.has("space")) return "here"
  const tried = sessionStorage.getItem(TRIED_KEY)
  sessionStorage.removeItem(TRIED_KEY)
  if (idOf(current.code) === on) return "here"
  const other = tried === on ? undefined : savedComputers().find((c) => idOf(c.code) === on)
  if (!other) return "unknown"
  sessionStorage.setItem(TRIED_KEY, on)
  openComputer(other)
  history.replaceState(null, "", url.pathname + url.search)
  window.location.reload()
  return "switching"
}
