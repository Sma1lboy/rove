/**
 * The one dictation button. Bracket text like every other composer control, never a floating
 * action: `Say` → `Stop 0:03` → `Hearing…`. Two ways to talk: tap to start and tap again to stop, or
 * hold it and let go. Either hands the transcript to `onText`, except that where the caller passes `onSend`,
 * a hold let go in place sends it; slid up past `SLIDE_PX` first, it goes to `onText` to be edited.
 */

import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { t, useLocale } from "../i18n/index.ts"
import { isTouch } from "../key-hints.ts"
import { type Store, createStore, useStore } from "../store.ts"
import { toast } from "../ui.ts"
import * as C from "../ui/composer.ts"
import { type HapticKind, haptic } from "../ui/haptic.ts"
import {
  Dictation,
  type DictationPhase,
  type DictationResult,
  type DictationScope,
  type Handoff,
} from "./dictation.ts"

const clock = (seconds: number) => `0:${String(Math.floor(seconds)).padStart(2, "0")}`
/** A press held this long is a hold, not a tap. */
const HOLD_MS = 300
/** How far up a held press slides before letting go edits instead of sending. */
const SLIDE_PX = 48
/** A short tick: the iPhone app's haptics, else a vibration where the platform has one (Android). */
const tick = (kind?: HapticKind) => {
  haptic(kind)
  navigator.vibrate?.(8)
}

interface Press {
  readonly y: number
  timer: number
  held: boolean
  armed: boolean
  started: Promise<unknown> | null
}

export interface DictationFace {
  readonly phase: DictationPhase
  /** `0:03` */
  readonly time: string
  readonly seconds: number
  /** Loudness of the last tick, 0–1. */
  readonly level: number
  /** Recording because the button is held, not tapped: letting go stops it. */
  readonly held: boolean
  /** Held and slid up: letting go puts the text in the field instead of sending it. */
  readonly armed: boolean
  /** A held take's text so far, from a local recognizer; empty otherwise. */
  readonly partial: string
}

/** One answer per bridge: the bar and every button ask the same question; Settings answers it after a setup. */
const availableBy = new WeakMap<BridgeClient, Store<boolean | null>>()
const asked = new WeakSet<BridgeClient>()

function availableStore(client: BridgeClient): Store<boolean | null> {
  let store = availableBy.get(client)
  if (!store) {
    store = createStore<boolean | null>(null)
    availableBy.set(client, store)
  }
  return store
}

/** A page off HTTPS or localhost has no microphone API: a mic there could only fail, so none is shown. */
const canRecord = (): boolean =>
  typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function"

/** Settings → Voice after an install or a saved endpoint: the mic shows (or hides) without a reload. */
export function setVoiceAvailable(client: BridgeClient, available: boolean): void {
  availableStore(client).set(available && canRecord())
}

/** The slice of a `voice.status` reply that says whether the mic belongs on the page. */
export interface VoiceStatusReply {
  readonly available?: boolean
  readonly ready?: boolean
  readonly model?: string | null
}

/** `available` from a bridge that reports setup; an older one only knows whether a sidecar answers. */
export const isAvailable = (status: VoiceStatusReply): boolean =>
  status.available ?? (status.ready === true || (status.model ?? null) !== null)

/** Whether dictation is set up on this host (a sidecar answers, or one is set up and starting); null while asking. */
export function useVoiceHosted(client: BridgeClient): boolean | null {
  const store = availableStore(client)
  const available = useStore(store)
  useEffect(() => {
    if (asked.has(client)) return
    asked.add(client)
    // On open, not on mount: asked before the socket is up, the request fails and the mic would stay hidden.
    client.onOpen(() => {
      client.request<VoiceStatusReply>("voice.status").then(
        (status) => store.set(isAvailable(status) && canRecord()),
        () => store.set(false),
      )
    })
  }, [client, store])
  return available
}

/** A phone with dictation set up talks first: opening a session must not raise the keyboard. Unasked counts as set up. */
export const talksFirst = (client: BridgeClient): boolean => isTouch() && availableStore(client).get() !== false

export function DictationButton(props: {
  readonly client: BridgeClient
  /** Read at stop, not at mount: the draft and the conversation as they are when the take ends. */
  readonly context: () => DictationScope
  readonly onText: (text: string) => void
  /** Where a hold let go in place sends the transcript (slid up, it goes to `onText`); without it the slide does nothing. */
  readonly onSend?: (text: string) => void
  /** With `onSend`: the computer transcribes and sends a hold let go in place, and `onHandedOff` runs once it has the audio. */
  readonly handoff?: () => Promise<Handoff>
  readonly onHandedOff?: () => void
  /** A press too short to be a hold. Without it a tap starts a take and the next tap stops it. */
  readonly onTap?: () => void
  readonly disabled?: boolean
  /** The box, by recording state and whether a hold is slid up to edit; defaults to a composer-bar chip. */
  readonly look?: (recording: boolean, armed: boolean) => string
  /** The idle label (the accessible name when `face` draws the inside); defaults to `Say`. */
  readonly idle?: string
  /** Draws the inside instead of the text label: a waveform, an icon. */
  readonly face?: (state: DictationFace) => ReactNode
}) {
  useLocale()
  // The recorder outlives renders; it must read the context and callbacks as they are at stop, not at mount.
  const latest = useRef(props)
  latest.current = props
  const dictation = useRef<Dictation | null>(null)
  if (dictation.current === null) dictation.current = new Dictation(props.client, () => latest.current.context())
  const view = useStore(dictation.current.view)
  const hosted = useVoiceHosted(props.client)
  const press = useRef<Press | null>(null)
  const afterHold = useRef(false)
  const [hold, setHold] = useState<{ armed: boolean } | null>(null)

  // A phone never shows `title`: a take that failed (no mic, no permission, the bridge) says so out loud.
  useEffect(() => {
    if (view.error) toast(t("voice.failed", { error: view.error }), "error")
  }, [view.error])

  useEffect(
    () => () => {
      if (press.current) window.clearTimeout(press.current.timer)
      dictation.current?.cancel()
    },
    [],
  )

  const deliver = (result: DictationResult | null, send: boolean) => {
    // `send`: a hold let go where it was pressed; a tap or a hold slid up is to edit.
    if (!result?.text) return
    const { onSend, onText } = latest.current
    if (send && onSend) onSend(result.text)
    else onText(result.text)
  }
  const toggle = () => void dictation.current?.toggle().then((result) => deliver(result, false))

  const down = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const p: Press = { y: e.clientY, timer: 0, held: false, armed: false, started: null }
    // Only an idle recorder can be held; a tap-started recording is stopped by the next tap.
    if (view.phase === "idle" || view.phase === "error") {
      p.timer = window.setTimeout(() => {
        p.held = true
        // A held take streams, so the words show while they are said; a tapped one is sent once.
        p.started = dictation.current?.start(true) ?? null
        setHold({ armed: false })
        tick("medium")
      }, HOLD_MS)
    }
    press.current = p
  }
  const move = (e: PointerEvent<HTMLButtonElement>) => {
    const p = press.current
    if (!p?.held || !latest.current.onSend) return
    const armed = p.y - e.clientY > SLIDE_PX
    if (armed === p.armed) return
    p.armed = armed
    setHold({ armed })
    tick()
  }
  const up = async () => {
    const p = press.current
    press.current = null
    if (!p) return
    window.clearTimeout(p.timer)
    // With `onTap` the click that follows is the tap; the one after a hold is not.
    afterHold.current = p.held
    if (!p.held) return latest.current.onTap ? undefined : toggle()
    tick()
    setHold(null)
    await p.started
    const result = (await dictation.current?.stop(p.armed ? undefined : latest.current.handoff)) ?? null
    if (result?.sent) latest.current.onHandedOff?.()
    else deliver(result, !p.armed)
  }
  const cancel = async () => {
    const p = press.current
    press.current = null
    if (!p) return
    window.clearTimeout(p.timer)
    if (!p.held) return
    setHold(null)
    await p.started
    dictation.current?.cancel()
  }

  const label =
    view.phase === "recording"
      ? t(hold ? "voice.release" : "voice.stop", { time: clock(view.seconds) })
      : view.phase === "transcribing"
        ? t("voice.working")
        : (props.idle ?? t("voice.say"))
  const recording = view.phase === "recording"
  const armed = hold?.armed ?? false

  // No mic until dictation is set up here (Settings → Voice): a button that can only fail is worse than none.
  if (hosted !== true) return null
  return (
    <button
      type="button"
      className={`${(props.look ?? C.dictateChip)(recording, armed)} ${C.DICTATE_PRESS}`}
      disabled={props.disabled || view.phase === "transcribing"}
      // What a surrounding box reads to light up with the take (the composer bar's capsule).
      data-recording={recording ? (armed ? "armed" : "on") : undefined}
      title={view.error ?? t("voice.hint")}
      aria-label={props.face ? label : undefined}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={() => void up()}
      onPointerCancel={() => void cancel()}
      onContextMenu={(e) => e.preventDefault()}
      // Pointer presses are handled above; a click with no pointer behind it is Enter or Space. `onTap` runs
      // here, not on pointerup: iOS raises the keyboard only for a focus made inside the click.
      onClick={(e) => {
        const held = afterHold.current
        afterHold.current = false
        if (props.onTap) return held ? undefined : props.onTap()
        if (e.detail === 0) toggle()
      }}
    >
      {props.face ? (
        props.face({
          phase: view.phase,
          time: clock(view.seconds),
          seconds: view.seconds,
          level: view.level,
          held: hold !== null,
          armed,
          partial: view.partial,
        })
      ) : (
        <>
          {label}
          {recording && (
            <span className="inline-flex items-center" aria-hidden="true">
              {/* Opacity carries the level: the dot never resizes and never pushes the label around. */}
              <span
                className="size-1.5 rounded-full bg-current"
                style={{ opacity: 0.25 + Math.min(1, view.level * 12) * 0.75 }}
              />
            </span>
          )}
        </>
      )}
    </button>
  )
}
