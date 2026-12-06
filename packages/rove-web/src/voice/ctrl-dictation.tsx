import { IconCheck, IconX } from "@tabler/icons-react"
import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import type { BridgeClient } from "../bridge.ts"
import { t, useLocale } from "../i18n/index.ts"
import { isTouch } from "../key-hints.ts"
import { cancelHold } from "../prefix.tsx"
import { useStore } from "../store.ts"
import { toast } from "../ui.ts"
import { Button } from "../ui/button.tsx"
import { Dots } from "../ui/dots.tsx"
import { PILL, PILL_BAR, PILL_HEARD, PILL_STACK, PILL_WAVE } from "../ui/shell.ts"
import { words } from "../ui/term-composer.tsx"
import { useVoiceHosted } from "./dictation-button.tsx"
import { Dictation, type DictationResult } from "./dictation.ts"

const HOLD_MS = 300
const DOUBLE_TAP_MS = 400
const MAC = typeof navigator !== "undefined" && /Mac/.test(navigator.platform)
const KEY = MAC ? "Meta" : "Control"
const KEY_LABEL = MAC ? "⌘" : "Ctrl"
const BARS = Array.from({ length: 10 }, (_, i) => Math.sin((Math.PI * (i + 0.5)) / 10))

async function sendTake(
  client: BridgeClient,
  to: { readonly taskId: string; readonly tabId: string },
  result: DictationResult | null,
): Promise<void> {
  if (!result || result.sent) return
  if (!result.text) {
    if (result.reason === "silent") toast(t("voice.silent"), "error")
    else if (result.reason !== "short") toast(t("voice.nothing", { reason: result.reason ?? "" }))
    return
  }
  await client.request("tab.send", { ...to, prompt: result.text }).catch((err: unknown) => {
    toast(t("voice.failed", { error: err instanceof Error ? err.message : String(err) }), "error")
  })
}

function PillWave({ level, seconds }: { level: number; seconds: number }) {
  const loud = Math.min(1, level * 12)
  return (
    <span className={PILL_WAVE} aria-hidden="true">
      {BARS.map((envelope, i) => (
        <i
          // biome-ignore lint/suspicious/noArrayIndexKey: a bar is its position in the wave
          key={i}
          className={PILL_BAR}
          style={{
            transform: `scaleY(${Math.max(0.16, loud * envelope * (0.65 + 0.35 * Math.sin(seconds * 14 + i * 1.3)))})`,
          }}
        />
      ))}
    </span>
  )
}

interface Press {
  timer: number
  held: boolean
}

export function CtrlDictation(props: {
  readonly client: BridgeClient
  readonly taskId: string
  readonly tabId: string
  readonly active: boolean
}) {
  useLocale()
  const { client, taskId, tabId, active } = props
  const hosted = useVoiceHosted(client)
  const latest = useRef({ taskId, tabId })
  latest.current = { taskId, tabId }
  const started = useRef<Promise<unknown>>(Promise.resolve())
  const dictation = useRef<Dictation | null>(null)
  if (dictation.current === null)
    dictation.current = new Dictation(
      client,
      () => ({ draft: "", ...latest.current }),
      (result, why) => {
        if (why === "stalled") toast(t("voice.micLost"), "error")
        void sendTake(client, latest.current, result)
      },
    )
  const d = dictation.current
  const view = useStore(d.view)
  const [held, setHeld] = useState(false)
  const finish = async () => {
    await started.current
    await sendTake(client, latest.current, await d.stop(async () => ({ ...latest.current, prefix: "" })))
  }
  const drop = () => void started.current.then(() => d.cancel())
  const actions = useRef({ finish, drop })
  actions.current = { finish, drop }

  useEffect(() => {
    if (view.error) toast(t("voice.failed", { error: view.error }), "error")
  }, [view.error])

  useEffect(() => {
    if (!active || hosted !== true || isTouch()) return
    let press: Press | null = null
    let lastTap = 0
    const begin = () => {
      started.current = d.start(true)
    }
    const backOut = () => {
      lastTap = 0
      if (!press) return
      window.clearTimeout(press.timer)
      if (press.held) {
        setHeld(false)
        actions.current.drop()
      }
      press = null
    }
    const onDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && d.recording) {
        e.preventDefault()
        e.stopPropagation()
        backOut()
        return actions.current.drop()
      }
      if (e.key !== KEY) return backOut()
      if (e.repeat || press || e.shiftKey || e.altKey || (MAC ? e.ctrlKey : e.metaKey)) return
      const p: Press = { timer: 0, held: false }
      if (!d.recording && d.view.get().phase !== "transcribing") {
        p.timer = window.setTimeout(() => {
          p.held = true
          cancelHold()
          setHeld(true)
          begin()
        }, HOLD_MS)
      }
      press = p
    }
    const onUp = (e: KeyboardEvent) => {
      if (e.key !== KEY || !press) return
      const p = press
      press = null
      window.clearTimeout(p.timer)
      if (p.held) setHeld(false)
      if (p.held || d.recording) {
        lastTap = 0
        return void actions.current.finish()
      }
      if (d.view.get().phase === "transcribing") return
      const now = Date.now()
      if (now - lastTap > DOUBLE_TAP_MS) {
        lastTap = now
        return
      }
      lastTap = 0
      begin()
    }
    window.addEventListener("keydown", onDown, true)
    window.addEventListener("keyup", onUp, true)
    window.addEventListener("pointerdown", backOut, true)
    window.addEventListener("blur", backOut)
    return () => {
      backOut()
      window.removeEventListener("keydown", onDown, true)
      window.removeEventListener("keyup", onUp, true)
      window.removeEventListener("pointerdown", backOut, true)
      window.removeEventListener("blur", backOut)
      d.cancel()
    }
  }, [active, hosted, d])

  if (view.phase !== "recording" && view.phase !== "transcribing") return null
  const recording = view.phase === "recording"
  const heard = view.partial.trim()
  return createPortal(
    <div className={PILL_STACK}>
      {heard && (
        <span className={`${PILL_HEARD} ${recording ? "text-ink" : "text-muted"}`}>
          <span>
            {words(heard).map((word, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a word is its place in the take; only new ones mount
              <span key={i} className="motion-safe:animate-fade-in">
                {word}
              </span>
            ))}
          </span>
        </span>
      )}
      <output className={PILL} aria-label={recording ? undefined : t("voice.working")}>
        {!recording ? (
          <span className="px-2 text-muted">
            <Dots />
          </span>
        ) : held ? (
          <PillWave level={view.level} seconds={view.seconds} />
        ) : (
          <>
            <Button variant="pillDrop" title={t("voice.pillDrop")} onClick={drop}>
              <IconX className="size-3" aria-hidden="true" />
            </Button>
            <PillWave level={view.level} seconds={view.seconds} />
            <Button variant="pillSend" title={t("voice.pillSend", { key: KEY_LABEL })} onClick={() => void finish()}>
              <IconCheck className="size-3" aria-hidden="true" />
            </Button>
          </>
        )}
      </output>
    </div>,
    document.body,
  )
}
