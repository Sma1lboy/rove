import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { kvStatePath } from "@sma1lboy/rove-core/env.ts"
import { logClientError } from "@sma1lboy/rove-daemon/client/client-log.ts"

const WRITE_AFTER_MS = 250
const MAX_KEPT = 100

export const draftsPath = (): string => join(dirname(kvStatePath()), "drafts.json")

const typed = new Map<string, string>()
const listeners = new Set<() => void>()
let kept = new Map<string, string>()
let timer: ReturnType<typeof setTimeout> | undefined
let flushesOnExit = false

function read(): Map<string, string> {
  try {
    const raw: unknown = JSON.parse(readFileSync(draftsPath(), "utf8"))
    if (!raw || typeof raw !== "object") return new Map()
    return new Map(Object.entries(raw).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
  } catch {
    return new Map()
  }
}

export function loadDrafts(): void {
  kept = read()
}

export function flushDrafts(): void {
  clearTimeout(timer)
  if (typed.size === 0) return
  const next = read()
  for (const [key, text] of typed) {
    next.delete(key)
    if (text !== "") next.set(key, text)
  }
  const path = draftsPath()
  const tmp = `${path}.${process.pid}.tmp`
  try {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(tmp, JSON.stringify(Object.fromEntries([...next].slice(-MAX_KEPT))), { mode: 0o600 })
    renameSync(tmp, path)
    kept = next
    typed.clear()
  } catch (err) {
    logClientError("drafts", err)
  }
}

export const getDraft = (key: string): string => typed.get(key) ?? kept.get(key) ?? ""

export function setDraft(key: string, text: string): void {
  if (getDraft(key) === text) return
  typed.set(key, text)
  if (!flushesOnExit) {
    flushesOnExit = true
    process.on("exit", flushDrafts)
  }
  clearTimeout(timer)
  timer = setTimeout(flushDrafts, WRITE_AFTER_MS)
  timer.unref?.()
  for (const listener of listeners) listener()
}

export function subscribeDrafts(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function sentDraft(key: string): () => void {
  const sent = getDraft(key)
  return () => {
    if (getDraft(key) === sent) setDraft(key, "")
  }
}
