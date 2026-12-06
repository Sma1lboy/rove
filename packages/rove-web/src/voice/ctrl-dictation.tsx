import { useEffect, useRef, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { t, useLocale } from "../i18n/index.ts"
import { isTouch } from "../key-hints.ts"
import { cancelHold } from "../prefix.tsx"
import { useStore } from "../store.ts"
import { toast } from "../ui.ts"
import { TERM_DICTATE } from "../ui/shell.ts"
import { useVoiceHosted } from "./dictation-button.tsx"
import { Dictation, type DictationResult } from "./dictation.ts"

const HOLD_MS = 300
const MAC = typeof navigator !== "undefined" && /Mac/.test(navigator.platform)
const KEY = MAC ? "Meta" : "Control"
const KEY_LABEL = MAC ? "⌘" : "Ctrl"
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`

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
  const view = useStore(dictation.current.view)
  const [held, setHeld] = useState(false)

  useEffect(() => {
    if (view.error) toast(t("voice.failed", { error: view.error }), "error")
  }, [view.error])

  useEffect(() => {
    const d = dictation.current
    if (!active || hosted !== true || isTouch() || !d) return
    let press: Press | null = null
    let started: Promise<unknown> = Promise.resolve()
    const begin = () => {
      started = d.start(true)
    }
    const finish = async () => {
      await started
      await sendTake(client, latest.current, await d.stop(async () => ({ ...latest.current, prefix: "" })))
    }
    const backOut = () => {
      if (!press) return
      window.clearTimeout(press.timer)
      if (press.held) {
        setHeld(false)
        void started.then(() => d.cancel())
      }
      press = null
    }
    const onDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && d.recording) {
        e.preventDefault()
        e.stopPropagation()
        backOut()
        return void started.then(() => d.cancel())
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
      if (p.held || d.recording) void finish()
      else if (d.view.get().phase !== "transcribing") begin()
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
  }, [active, hosted, client])

  if (view.phase !== "recording" && view.phase !== "transcribing") return null
  const time = clock(view.seconds)
  return (
    <output className={TERM_DICTATE}>
      {view.phase === "transcribing" ? (
        t("voice.working")
      ) : (
        <>
          <span
            className="size-1.5 rounded-full bg-error"
            style={{ opacity: 0.25 + Math.min(1, view.level * 12) * 0.75 }}
            aria-hidden="true"
          />
          {t(held ? "voice.ctrlRelease" : "voice.ctrlAgain", { key: KEY_LABEL, time })}
          {view.partial && <span className="max-w-[40ch] truncate text-muted">{view.partial}</span>}
        </>
      )}
    </output>
  )
}
