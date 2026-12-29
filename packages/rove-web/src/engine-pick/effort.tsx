import { RollWord } from "@sma1lboy/rove-ui/motion.tsx"
import { useEffect, useRef } from "react"
import { chordCandidates } from "../keys/chord.ts"
import { isTouch } from "../keys/key-hints.ts"
import { keysOf } from "../keys/user-keys.ts"
import { createStore, useStore } from "../store.ts"
import { toast } from "../ui.ts"

const COMMIT_MS = 600

export function stepEffort(levels: readonly string[], current: string, by: 1 | -1): string | null {
  const found = levels.indexOf(current)
  // ponytail: an unset effort is the engine's own default, which Rove cannot read; it steps as if it were medium
  const at = found >= 0 ? found : Math.max(0, levels.indexOf("medium"))
  const next = levels[Math.max(0, Math.min(levels.length - 1, at + by))]
  return next === undefined || next === current ? null : next
}

interface Want {
  readonly from: string
  readonly want: string
  readonly sent: readonly string[]
}

const wants = createStore<Readonly<Record<string, Want>>>({})
const timers = new Map<string, number>()
const chains = new Map<string, Promise<void>>()

const stillOurs = (entry: Want | undefined, server: string): entry is Want =>
  !!entry && (server === entry.from || entry.sent.includes(server))

const put = (key: string, entry: Want) => wants.set({ ...wants.get(), [key]: entry })

/** Records the press at once; `send` runs when the presses stop, one at a time, and a failure rolls back. */
export function pickEffort(
  key: string,
  server: string,
  want: string,
  send: (effort: string) => Promise<void>,
  why: (err: unknown) => string,
): void {
  const commit = async () => {
    const now = wants.get()[key]
    if (!now) return
    const last = now.sent.at(-1) ?? now.from
    if (now.want === last) return
    put(key, { ...now, sent: [...now.sent, now.want] })
    try {
      await send(now.want)
    } catch (err) {
      const after = wants.get()[key] ?? now
      put(key, { from: after.from, want: after.want === now.want ? last : after.want, sent: [...now.sent, last] })
      toast(why(err), "error")
    }
  }
  const now = wants.get()[key]
  put(key, stillOurs(now, server) ? { ...now, want } : { from: server, want, sent: [] })
  window.clearTimeout(timers.get(key))
  timers.set(
    key,
    window.setTimeout(() => {
      chains.set(key, (chains.get(key) ?? Promise.resolve()).then(commit))
    }, COMMIT_MS),
  )
}

export function shownEffort(key: string, server: string): string {
  const entry = wants.get()[key]
  return stillOurs(entry, server) ? entry.want : server
}

/** The effort to draw for a running session, and how to change it. */
export function useEffortPick(
  key: string,
  server: string,
  send: (effort: string) => Promise<void>,
  why: (err: unknown) => string,
): { readonly effort: string; readonly pick: (effort: string) => void } {
  useStore(wants)
  return { effort: shownEffort(key, server), pick: (want) => pickEffort(key, server, want, send, why) }
}

export function effortKey(
  e: KeyboardEvent,
  now: { readonly levels: readonly string[]; readonly value: string; readonly onStep: (effort: string) => void },
): void {
  const box = e.target as { readonly tagName?: string; readonly value?: string } | null
  if (e.defaultPrevented || e.isComposing || box?.tagName !== "TEXTAREA" || box.value !== "") return
  const pressed = chordCandidates(e)
  const is = (id: string) => keysOf(id).some((chord) => pressed.includes(chord))
  const by = is("chat.effort.up") ? 1 : is("chat.effort.down") ? -1 : 0
  if (!by || now.levels.length === 0) return
  e.preventDefault()
  const next = stepEffort(now.levels, now.value, by)
  if (next !== null) now.onStep(next)
}

/**
 * The effort word on an engine chip. It also gives the chip's composer shift+up / shift+down while the
 * message box is empty; with text there the arrows still select it.
 */
export function EffortWord(props: {
  levels: readonly string[]
  value: string
  onStep: (effort: string) => void
  wordClass?: string
}) {
  const word = useRef<HTMLSpanElement>(null)
  const live = useRef(props)
  live.current = props
  useEffect(() => {
    const form = word.current?.closest("form")
    if (!form || isTouch()) return
    const onKey = (e: KeyboardEvent) => effortKey(e, live.current)
    form.addEventListener("keydown", onKey)
    return () => form.removeEventListener("keydown", onKey)
  }, [])
  return (
    <>
      <RollWord ref={word} words={["", ...props.levels]} value={props.value} wordClass={props.wordClass} />
      <span className="sr-only">{props.value}</span>
    </>
  )
}
