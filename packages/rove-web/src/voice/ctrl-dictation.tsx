import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import type { BridgeClient } from "../bridge.ts"
import { t, useLocale } from "../i18n/index.ts"
import { createStore, useStore } from "../store.ts"
import { questionNow } from "../transcript/headless-live.ts"
import { backToBox, sendPlain } from "../transcript/outbox-store.ts"
import { toast } from "../ui.ts"
import { words } from "../ui/chat/term-composer.tsx"
import { PILL, PILL_BAR, PILL_HEARD, PILL_HINT, PILL_SLOT, PILL_STACK, PILL_WAVE } from "../ui/shell/shell.ts"
import { DICTATE_MAC as MAC, dictateCode, keyName, otherModifierHeld, recordingKey } from "./dictate-key.ts"
import { useVoiceHosted } from "./dictation-button.tsx"
import { Dictation, type DictationResult, type LandingStage, landed } from "./dictation.ts"
import { voiceTouch } from "./this-browser.ts"

const HOLD_MS = 300
const DOUBLE_TAP_MS = 400
const stageLabel = (stage?: string): string =>
  stage === "polishing"
    ? t("voice.stage.polishing")
    : stage === "typing"
      ? t("voice.stage.typing")
      : t("voice.stage.recognizing")
const BARS = Array.from({ length: 10 }, (_, i) => Math.sin((Math.PI * (i + 0.5)) / 10))

const movedSince = (to: Target, ask: string | undefined): boolean =>
  ask !== undefined && ask !== (questionNow(to.taskId, to.tabId) ?? ask)

async function sendTake(
  client: BridgeClient,
  to: { readonly taskId: string; readonly tabId: string },
  result: DictationResult | null,
  ask: string | undefined,
): Promise<void> {
  if (!result || result.sent) return
  if (!result.text) {
    if (result.reason === "silent") toast(t("voice.silent"), "error")
    else if (result.reason !== "short") toast(t("voice.nothing", { reason: result.reason ?? "" }))
    return
  }
  if (movedSince(to, ask)) backToBox({ client }, to.taskId, to.tabId, result.text)
  else await sendPlain(client, { ...to, ...(ask === undefined ? { aside: true } : { ask }) }, result.text)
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

type Target = { readonly taskId: string; readonly tabId: string }

export const focusedComposer = createStore<string | null>(null)

export function CtrlDictation(props: {
  readonly client: BridgeClient
  readonly to?: Target
  readonly scope?: Target
  readonly onText?: (text: string, focus: boolean) => void
  readonly onStart?: () => void
  readonly draft?: () => string
  readonly active: boolean
  readonly inline?: boolean
}) {
  useLocale()
  const { client, active } = props
  const hosted = useVoiceHosted(client)
  const latest = useRef(props)
  latest.current = props
  const asked = useRef<string | undefined>(undefined)
  const deliver = async (result: DictationResult | null) => {
    const { to, onText } = latest.current
    if (to) return sendTake(client, to, result, asked.current)
    if (!result || result.sent) return
    if (result.text) onText?.(result.text, true)
    else if (result.reason === "silent") toast(t("voice.silent"), "error")
    else if (result.reason !== "short") toast(t("voice.nothing", { reason: result.reason ?? "" }))
  }
  const started = useRef<Promise<unknown>>(Promise.resolve())
  const dictation = useRef<Dictation | null>(null)
  if (dictation.current === null)
    dictation.current = new Dictation(
      client,
      () => ({ draft: latest.current.draft?.() ?? "", ...(latest.current.to ?? latest.current.scope) }),
      (result, why) => {
        if (why === "stalled") toast(t("voice.micLost"), "error")
        void deliver(result)
      },
    )
  const d = dictation.current
  const view = useStore(d.view)
  const keyLabel = keyName(useStore(dictateCode))
  const [held, setHeld] = useState(false)
  const [landing, setLanding] = useState<LandingStage | null>(null)
  const landingFor = useRef("")
  const finish = async () => {
    await started.current
    const to = latest.current.to
    const said = d.view.get().partial
    const ask = asked.current
    const result = await d.stop(
      to && !movedSince(to, ask)
        ? async () => ({ ...to, prefix: "", ...(ask === undefined ? { aside: true } : { ask }) })
        : undefined,
    )
    if (result?.session) {
      landingFor.current = result.session
      const session = result.session
      setLanding({ stage: "recognizing", text: said })
      await landed(client, session, (now) => {
        if (landingFor.current === session) setLanding((was) => ({ stage: now.stage, text: now.text || was?.text }))
      })
      if (landingFor.current === result.session) setLanding(null)
    }
    await deliver(result)
  }
  const drop = () => void started.current.then(() => d.cancel())
  const actions = useRef({ finish, drop })
  actions.current = { finish, drop }

  useEffect(() => {
    if (view.error) toast(t("voice.failed", { error: view.error }), "error")
  }, [view.error])

  useEffect(() => {
    if (!active || hosted !== true || voiceTouch()) return
    let press: Press | null = null
    let lastTap = 0
    const begin = () => {
      const { to, onStart } = latest.current
      asked.current = to && questionNow(to.taskId, to.tabId)
      onStart?.()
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
      if (recordingKey.get()) return
      const code = dictateCode.get()
      if (!MAC && code === "AltRight" && e.key === "Control") return
      if (e.code !== code) return backOut()
      if (!code.startsWith("Meta")) e.preventDefault()
      if (e.repeat || press || otherModifierHeld(e, code)) return
      const p: Press = { timer: 0, held: false }
      if (!d.recording && d.view.get().phase !== "transcribing") {
        p.timer = window.setTimeout(() => {
          p.held = true
          setHeld(true)
          begin()
        }, HOLD_MS)
      }
      press = p
    }
    const onUp = (e: KeyboardEvent) => {
      const code = dictateCode.get()
      if (e.code !== code) return
      if (!code.startsWith("Meta")) e.preventDefault()
      if (!press) return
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

  const recording = view.phase === "recording"
  const busy = recording || view.phase === "transcribing"
  const live = busy || landing !== null
  const heard = (busy ? view.partial : (landing?.text ?? "")).trim()
  const pill = (
    <output className={PILL} aria-label={recording ? undefined : t("voice.working")}>
      {!recording ? (
        <span className="flex items-center gap-1 px-2 text-meta text-muted-foreground">
          <Dots />
          {stageLabel(landing?.stage)}
        </span>
      ) : held ? (
        <PillWave level={view.level} seconds={view.seconds} />
      ) : (
        <>
          <Button variant="pillDrop" title={t("voice.pillDrop")} onClick={drop}>
            <Icon name="close" size="xs" />
          </Button>
          <PillWave level={view.level} seconds={view.seconds} />
          <Button
            variant="pillSend"
            title={t(props.to ? "voice.pillSend" : "voice.pillDone", { key: keyLabel })}
            onClick={() => void finish()}
          >
            <Icon name="check" size="xs" />
          </Button>
        </>
      )}
    </output>
  )
  if (props.inline) {
    return (
      <span className={PILL_SLOT}>
        {live ? (
          <>
            {pill}
            <span className={`truncate text-meta ${recording ? "text-ink" : "text-muted-foreground"}`}>{heard}</span>
          </>
        ) : (
          hosted === true && !voiceTouch() && <span className={PILL_HINT}>{t("voice.keyHint", { key: keyLabel })}</span>
        )}
      </span>
    )
  }
  if (!live) return null
  return createPortal(
    <div className={PILL_STACK}>
      {heard && (
        <span className={`${PILL_HEARD} ${recording ? "text-ink" : "text-muted-foreground"}`}>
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
      {pill}
    </div>,
    document.body,
  )
}
