import type { WidgetCard } from "@sma1lboy/rove-core/cards/cards.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useEffect, useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import { SANDBOX_FRAME, framePage, tellFrame, useFrameLoad, useFrameMessages } from "../lib/sandbox-frame.ts"
import * as s from "../ui/chat/transcript.ts"
import { useCardHost } from "./card-host.tsx"

export const WIDGET_FRAME = framePage("widget-frame.html")
export const WIDGET_MAX_HEIGHT = 640
const THEME = [
  "paper",
  "inset",
  "line",
  "ink",
  "subtle",
  "accent",
  "radius-sm",
  "sans",
  "fs-meta",
  "fs-body",
  "fs-title",
]

export interface WidgetSaid {
  readonly ready: boolean
  readonly height: number
  readonly send: { readonly label: string; readonly text: string } | null
  readonly failed: boolean
}

export function widgetSaid(data: unknown): WidgetSaid | null {
  if (typeof data !== "object" || data === null) return null
  const msg = data as Record<string, unknown>
  if (msg.rove !== "widget") return null
  const send = msg.send as Record<string, unknown> | null | undefined
  const label = typeof send?.label === "string" ? send.label.trim().slice(0, 60) : ""
  const text = typeof send?.text === "string" ? send.text.trim().slice(0, 2000) : ""
  const height = typeof msg.height === "number" && Number.isFinite(msg.height) ? msg.height : 0
  return {
    ready: msg.ready === true,
    height: Math.max(0, Math.min(WIDGET_MAX_HEIGHT, Math.round(height))),
    send: label && text ? { label, text } : null,
    failed: typeof msg.failed === "string" && msg.failed !== "",
  }
}

export function WidgetCardView({ card, live }: { card: WidgetCard | null; live: boolean }) {
  const host = useCardHost()
  const frame = useRef<HTMLIFrameElement>(null)
  const [ready, setReady] = useState(false)
  const [said, setSaid] = useState<WidgetSaid | null>(null)
  const { attempt, missing, onLoad } = useFrameLoad(WIDGET_FRAME, ready)
  const [asked, setAsked] = useState("")
  const source = card?.source ?? ""

  useFrameMessages(frame, (data) => {
    const next = widgetSaid(data)
    if (!next) return
    if (next.ready) setReady(true)
    else setSaid(next)
  })

  useEffect(() => {
    if (!ready) return
    const root = document.documentElement
    const look = getComputedStyle(root)
    const theme = Object.fromEntries(THEME.map((name) => [name, look.getPropertyValue(`--${name}`).trim()]))
    tellFrame(frame, { rove: "widget", html: source, done: !live, theme, scheme: look.colorScheme })
  }, [ready, source, live])

  const send = said?.send ?? null
  return (
    <section className={live ? s.CARD_LIVE : s.CARD} data-card="widget" data-card-live={live ? "" : undefined}>
      <iframe
        key={attempt}
        ref={frame}
        title={t("transcript.cardWidget")}
        {...SANDBOX_FRAME}
        src={WIDGET_FRAME}
        onLoad={onLoad}
        className={s.CARD_FRAME}
        style={{ height: said?.height ?? 0 }}
      />
      {missing && !ready ? <p className={s.CARD_NOTE}>{t("transcript.cardWidgetUnserved")}</p> : null}
      {said?.failed ? <p className={s.CARD_NOTE}>{t("transcript.cardWidgetFailed")}</p> : null}
      {host && send && !live ? (
        <div className={s.CARD_FOOT}>
          <Button
            tone="primary"
            disabled={asked === send.text}
            onClick={() => {
              setAsked(send.text)
              host.send(send.text).catch(() => setAsked(""))
            }}
          >
            {asked === send.text ? t("transcript.cardWidgetSent") : send.label}
          </Button>
          <span className={s.CARD_SEND_PREVIEW}>{send.text}</span>
        </div>
      ) : null}
    </section>
  )
}
