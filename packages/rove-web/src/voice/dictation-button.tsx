import { type HapticKind, haptic } from "@sma1lboy/rove-ui/haptic.ts"
import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { t, useLocale } from "../i18n/index.ts"
import { type Store, createStore, useStore } from "../store.ts"
import { toast } from "../ui.ts"
import * as C from "../ui/chat/composer.ts"
import { Dictation, type DictationPhase, type DictationResult, type DictationScope } from "./dictation.ts"
import { browserDictation, canRecord, voiceTouch } from "./this-browser.ts"

const clock = (seconds: number) => `0:${String(Math.floor(seconds)).padStart(2, "0")}`
const HOLD_MS = 300
const tick = (kind?: HapticKind) => {
  haptic(kind)
  navigator.vibrate?.(8)
}

interface Press {
  timer: number
  held: boolean
  started: Promise<unknown> | null
}

export interface DictationFace {
  readonly phase: DictationPhase
  readonly time: string
  readonly seconds: number
  readonly level: number
  readonly held: boolean
  readonly partial: string
}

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

export function setVoiceAvailable(client: BridgeClient, available: boolean): void {
  availableStore(client).set(available && canRecord())
}

export interface VoiceStatusReply {
  readonly available?: boolean
  readonly ready?: boolean
  readonly model?: string | null
}

export const isAvailable = (status: VoiceStatusReply): boolean =>
  status.available ?? (status.ready === true || (status.model ?? null) !== null)

export function useVoiceHosted(client: BridgeClient): boolean | null {
  const store = availableStore(client)
  const available = useStore(store)
  const here = useStore(browserDictation)
  useEffect(() => {
    if (asked.has(client)) return
    asked.add(client)
    client.onOpen(() => {
      client.request<VoiceStatusReply>("voice.status").then(
        (status) => store.set(isAvailable(status) && canRecord()),
        () => store.set(false),
      )
    })
  }, [client, store])
  return here === "off" ? false : available
}

export const talksFirst = (client: BridgeClient): boolean =>
  voiceTouch() && browserDictation.get() !== "off" && availableStore(client).get() !== false

export function DictationButton(props: {
  readonly client: BridgeClient
  readonly context: () => DictationScope
  readonly onText: (text: string) => void
  readonly onTap?: () => void
  readonly disabled?: boolean
  readonly look?: (recording: boolean) => string
  readonly idle?: string
  readonly face?: (state: DictationFace) => ReactNode
  readonly before?: (state: DictationFace, cancel: () => void) => ReactNode
  readonly onRecording?: (recording: boolean) => void
}) {
  useLocale()
  const latest = useRef(props)
  latest.current = props
  const dictation = useRef<Dictation | null>(null)
  if (dictation.current === null)
    dictation.current = new Dictation(
      props.client,
      () => latest.current.context(),
      (result, why) => {
        if (why === "stalled") toast(t("voice.micLost"), "error")
        deliver(result)
      },
    )
  const view = useStore(dictation.current.view)
  const hosted = useVoiceHosted(props.client)
  const press = useRef<Press | null>(null)
  const afterHold = useRef(false)
  const [held, setHeld] = useState(false)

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

  function deliver(result: DictationResult | null) {
    if (!result || result.sent) return
    if (!result.text) {
      if (result.reason === "silent") toast(t("voice.silent"), "error")
      else if (result.reason !== "short") toast(t("voice.nothing", { reason: result.reason ?? "" }))
      return
    }
    latest.current.onText(result.text)
  }
  const toggle = () => void dictation.current?.toggle().then(deliver)

  const down = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const p: Press = { timer: 0, held: false, started: null }
    if (view.phase === "idle" || view.phase === "error") {
      p.timer = window.setTimeout(() => {
        p.held = true
        p.started = dictation.current?.start(true) ?? null
        setHeld(true)
        tick("medium")
      }, HOLD_MS)
    }
    press.current = p
  }
  const up = async () => {
    const p = press.current
    press.current = null
    if (!p) return
    window.clearTimeout(p.timer)
    afterHold.current = p.held
    if (!p.held) return latest.current.onTap ? undefined : toggle()
    tick()
    setHeld(false)
    await p.started
    deliver((await dictation.current?.stop()) ?? null)
  }
  const cancel = async () => {
    const p = press.current
    press.current = null
    if (!p) return
    window.clearTimeout(p.timer)
    if (!p.held) return
    setHeld(false)
    await p.started
    dictation.current?.cancel()
  }

  const label =
    view.phase === "recording"
      ? t(held ? "voice.release" : "voice.stop", { time: clock(view.seconds) })
      : view.phase === "transcribing"
        ? t("voice.working")
        : (props.idle ?? t("voice.say"))
  const recording = view.phase === "recording"
  useEffect(() => void latest.current.onRecording?.(recording), [recording])
  const state: DictationFace = {
    phase: view.phase,
    time: clock(view.seconds),
    seconds: view.seconds,
    level: view.level,
    held,
    partial: view.partial,
  }

  if (hosted !== true) return null
  return (
    <>
      {props.before?.(state, () => dictation.current?.cancel())}
      <button
        type="button"
        className={`${(props.look ?? C.dictateChip)(recording)} ${C.DICTATE_PRESS}`}
        disabled={props.disabled || view.phase === "transcribing"}
        data-recording={recording ? "on" : undefined}
        title={view.error ?? t("voice.hint")}
        aria-label={props.face ? label : undefined}
        onPointerDown={down}
        onPointerUp={() => void up()}
        onPointerCancel={() => void cancel()}
        onContextMenu={(e) => e.preventDefault()}
        onClick={(e) => {
          const wasHeld = afterHold.current
          afterHold.current = false
          if (props.onTap) return wasHeld ? undefined : props.onTap()
          if (e.detail === 0) toggle()
        }}
      >
        {props.face ? (
          props.face(state)
        ) : (
          <>
            {label}
            {recording && (
              <span className="inline-flex items-center" aria-hidden="true">
                <span
                  className="size-1.5 rounded-full bg-current"
                  style={{ opacity: 0.25 + Math.min(1, view.level * 12) * 0.75 }}
                />
              </span>
            )}
          </>
        )}
      </button>
    </>
  )
}
