import { useEffect, useRef } from "react"
import type { BridgeClient } from "../../bridge.ts"
import { t } from "../../i18n/index.ts"
import { chordCandidates } from "../../keys/chord.ts"
import { type EscapePress, terminalMayFocus } from "../../keys/esc-interrupt.ts"
import { hud } from "../../keys/prefix-state.ts"
import { userKeys } from "../../keys/user-keys.ts"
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

  hand(to: { readonly stream: string; readonly asking: boolean }, type: (key: string) => void): void {
    if (to.stream !== this.stream || to.asking || Date.now() - this.since > HELD_MS) this.drop()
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

const secondStrokeDue = (): boolean => hud.get().guide?.kind === "prefix"
const lastRun = (): number => hud.get().entries.at(-1)?.id ?? 0

function startsPrefix(e: KeyboardEvent): boolean {
  const strokes = chordCandidates(e)
  return userKeys.get().prefix.firstStrokes.some((first) => strokes.includes(first))
}

export function catchEarlyKeys(free: () => boolean, take: (key: string) => void): () => void {
  let seen = lastRun()
  let keysElsewhere = false
  let kept = false
  const stopWatching = hud.subscribe(() => {
    if (lastRun() > seen) keysElsewhere = true
    seen = Math.max(seen, lastRun())
  })
  const onKey = (e: KeyboardEvent) => {
    if (secondStrokeDue() || startsPrefix(e)) return
    if (e.ctrlKey || e.metaKey || e.altKey) {
      setTimeout(() => {
        if (e.defaultPrevented) keysElsewhere = true
      })
      return
    }
    if (e.key === "Tab" && !kept) keysElsewhere = true
    const key = keysElsewhere ? null : earlyKey(e)
    if (key === null || !free()) return
    e.preventDefault()
    e.stopImmediatePropagation()
    kept = true
    take(key)
  }
  window.addEventListener("keydown", onKey, { capture: true })
  return () => {
    stopWatching()
    window.removeEventListener("keydown", onKey, { capture: true })
  }
}

export function useEarlyKeys(
  client: BridgeClient,
  stream: string,
  handle: TermHandle | null,
  { mine, failed, asking }: { readonly mine: boolean; readonly failed: boolean; readonly asking: boolean },
): void {
  const open = useStore(client.conn).state === "open"
  const catching = mine && open && !failed
  const early = useRef<EarlyKeys | null>(null)
  const askingNow = useRef(asking)
  askingNow.current = asking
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
      early.current?.hand({ stream: handle.stream, asking: askingNow.current }, (key) => handle.term.input(key, true))
      return
    }
    return catchEarlyKeys(
      () => !covered() && terminalMayFocus(),
      (key) => {
        if (early.current?.stream === stream) early.current.take(key)
      },
    )
  }, [catching, handle, stream])
}
