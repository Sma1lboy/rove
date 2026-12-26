import { currentComputer } from "../machines/computers.ts"
import { clearCachedAttachments } from "../transcript/uploads/file-cache.ts"

const PREFIX = "rove.unsent."
export const KEEP_MS = 7 * 24 * 60 * 60_000
const ASK_MS = 500

type Machine = { readonly server: string; readonly code: string } | null
interface Kept<T> {
  readonly computer: string
  readonly at: number
  readonly value: T
}

const nameOf = (computer: Machine): string => (computer ? `${computer.server} ${computer.code}` : "")
const disk = (): Storage | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage
  } catch {
    return null
  }
}
const computer = nameOf(currentComputer())
export const OUTBOX = `rove.outbox${computer && ` ${computer}`}`
const own = `${PREFIX}${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
let active = false
let left = false
export const signedOut = (): boolean => left
let channel: BroadcastChannel | null = null

function read<T>(key: string): Kept<T> | null {
  try {
    const kept = JSON.parse(disk()?.getItem(key) ?? "null") as Kept<T> | null
    return kept && typeof kept.at === "number" && typeof kept.computer === "string" ? kept : null
  } catch {
    return null
  }
}

function pages(): string[] {
  const store = disk()
  if (!store) return []
  try {
    return Array.from({ length: store.length }, (_, i) => store.key(i) ?? "").filter((key) => key.startsWith(PREFIX))
  } catch {
    return []
  }
}

export function keepPage(value: unknown): boolean {
  if (!active) return false
  try {
    const store = disk()
    if (!store) return false
    if (value === null) store.removeItem(own)
    else store.setItem(own, JSON.stringify({ computer, at: Date.now(), value }))
    return true
  } catch {
    return false
  }
}

export function forgetPages(of: Machine = currentComputer()): void {
  const name = nameOf(of)
  if (name === computer) {
    active = false
    left = true
    try {
      sessionStorage.removeItem(OUTBOX)
    } catch {}
    void clearCachedAttachments()
    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function")
      window.dispatchEvent(new Event("rove:attachments-cleared"))
  }
  for (const key of pages()) if ((read(key)?.computer ?? name) === name) disk()?.removeItem(key)
}

export function holdPage(): void {
  if (active) return
  active = true
  if (typeof navigator !== "undefined" && navigator.locks) {
    void navigator.locks.request(own, () => new Promise(() => {})).catch(() => {})
    return
  }
  if (typeof BroadcastChannel === "undefined") return
  channel = new BroadcastChannel(PREFIX)
  channel.addEventListener("message", (event) => {
    if (event.data?.ask === own) channel?.postMessage({ here: own })
  })
}

async function ifClosed(key: string, then: () => void): Promise<void> {
  if (navigator.locks) {
    await navigator.locks.request(key, { ifAvailable: true }, (lock) => {
      if (lock) then()
    })
    return
  }
  const line = channel
  if (!line) return
  const open = await new Promise<boolean>((resolve) => {
    const done = (answer: boolean) => {
      clearTimeout(timer)
      line.removeEventListener("message", heard)
      resolve(answer)
    }
    const heard = (event: MessageEvent) => event.data?.here === key && done(true)
    const timer = setTimeout(() => done(false), ASK_MS)
    line.addEventListener("message", heard)
    line.postMessage({ ask: key })
  })
  if (!open) then()
}

export async function claimPages<T>(take: (value: T) => void): Promise<void> {
  for (const key of pages()) {
    if (key === own) continue
    const kept = read<T>(key)
    if (kept && Date.now() - kept.at > KEEP_MS) disk()?.removeItem(key)
    else if (kept?.computer === computer)
      await ifClosed(key, () => {
        const last = read<T>(key)
        disk()?.removeItem(key)
        if (last) take(last.value)
      }).catch(() => {})
  }
}
