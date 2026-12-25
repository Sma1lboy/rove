import { useEffect, useRef } from "react"
import type { BridgeClient } from "../../bridge.ts"
import { t } from "../../i18n/index.ts"
import { type EscapePress, terminalMayFocus } from "../../keys/esc-interrupt.ts"
import { covered } from "../../lib/focus-trap.ts"
import { useStore } from "../../store.ts"
import { toast } from "../../ui.ts"
import type { TermHandle } from "../term-contract.ts"
import { shownKeys } from "./keys-out.ts"

const HELD_MS = 20_000
const NAMED: Readonly<Record<string, string>> = { Enter: "\r", Backspace: "\x7f" }

export function earlyKey(press: EscapePress): string | null {
  if (press.defaultPrevented || press.isComposing || press.keyCode === 229) return null
  if (press.ctrlKey || press.metaKey || press.altKey) return null
  return NAMED[press.key] ?? ([...press.key].length === 1 ? press.key : null)
}

export class EarlyKeys {
  private held: string[] = []
  private since = 0

  constructor(
    readonly stream: string,
    private readonly lost: (keys: string) => void,
  ) {}

  take(key: string): void {
    if (this.held.length === 0) this.since = Date.now()
    this.held.push(key)
  }

  hand(stream: string, type: (key: string) => void): void {
    if (stream !== this.stream || Date.now() - this.since > HELD_MS) return this.drop()
    const keys = this.held
    this.held = []
    for (const key of keys) type(key)
  }

  drop(): void {
    const keys = this.held
    this.held = []
    if (keys.length > 0) this.lost(keys.join(""))
  }
}

export function useEarlyKeys(
  client: BridgeClient,
  stream: string,
  handle: TermHandle | null,
  { mine, failed }: { readonly mine: boolean; readonly failed: boolean },
): void {
  const open = useStore(client.conn).state === "open"
  const catching = mine && open && !failed
  const early = useRef<EarlyKeys | null>(null)
  useEffect(() => {
    if (!catching) return
    const keys = new EarlyKeys(stream, (lost) => toast(t("workspace.keysTooEarly", { keys: shownKeys(lost) }), "error"))
    early.current = keys
    return () => {
      early.current = null
      keys.drop()
    }
  }, [catching, stream])
  useEffect(() => {
    if (!catching) return
    if (handle) {
      early.current?.hand(handle.stream, (key) => handle.term.input(key, true))
      return
    }
    const onKey = (e: KeyboardEvent) => {
      const keys = early.current
      const key = earlyKey(e)
      if (!keys || key === null || covered() || !terminalMayFocus()) return
      e.preventDefault()
      e.stopImmediatePropagation()
      keys.take(key)
    }
    window.addEventListener("keydown", onKey, { capture: true })
    return () => window.removeEventListener("keydown", onKey, { capture: true })
  }, [catching, handle])
}
