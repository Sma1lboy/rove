/**
 * Settings → Connectors → Phone: a QR code that pairs a phone, so nobody has to read it off the terminal `rove --web`
 * started in. Each code carries its own device token, through Rove's end-to-end encrypted relay (`phone.pair`).
 * The phones paired that way are listed under it (`phone.list`), each with a Forget (`phone.forget`).
 */

import { useCallback, useEffect, useRef, useState } from "react"
import { type PairedPhone, roveAppOf } from "rove-bridge/protocol"
import { renderSVG } from "uqr"
import { errorText } from "./dialogs.tsx"
import { t, useLocale } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { Dots } from "./ui/dots.tsx"
import {
  BENTO,
  CARD_HEAD,
  CARD_HEAD_TITLE,
  CONFIRM_INLINE,
  SETTINGS_ACTIONS,
  SETTINGS_GROUP_HINT,
  SETTINGS_GROUP_LABEL,
  SETTINGS_NAME,
  SETTINGS_NOTE,
  bentoCardClass,
  foldClass,
} from "./ui/settings.ts"

const c = (key: string, params?: Record<string, string | number>): string => t(`settings.connectors.${key}`, params)

interface Pairing {
  readonly link: string
  readonly device: string
}

// ponytail: polled while Settings is open, so a phone that just scanned shows up; a push event if this grows.
const PHONES_POLL_MS = 5000

// ponytail: recent iPhones only; any other model id is shown as is.
const IPHONE_MODELS: Record<string, string> = {
  "iPhone14,4": "iPhone 13 mini",
  "iPhone14,5": "iPhone 13",
  "iPhone14,2": "iPhone 13 Pro",
  "iPhone14,3": "iPhone 13 Pro Max",
  "iPhone14,6": "iPhone SE",
  "iPhone14,7": "iPhone 14",
  "iPhone14,8": "iPhone 14 Plus",
  "iPhone15,2": "iPhone 14 Pro",
  "iPhone15,3": "iPhone 14 Pro Max",
  "iPhone15,4": "iPhone 15",
  "iPhone15,5": "iPhone 15 Plus",
  "iPhone16,1": "iPhone 15 Pro",
  "iPhone16,2": "iPhone 15 Pro Max",
  "iPhone17,3": "iPhone 16",
  "iPhone17,4": "iPhone 16 Plus",
  "iPhone17,1": "iPhone 16 Pro",
  "iPhone17,2": "iPhone 16 Pro Max",
  "iPhone17,5": "iPhone 16e",
  "iPhone18,3": "iPhone 17",
  "iPhone18,1": "iPhone 17 Pro",
  "iPhone18,2": "iPhone 17 Pro Max",
  "iPhone18,4": "iPhone Air",
}

/**
 * "iPhone 16 · iOS 26.5 · Rove app" from the user agent the phone's page reported. The Rove app adds its model id
 * (`roveAppOf`); a browser says only "iPhone · iOS 26.5". The phone's own name is in neither.
 */
export function phoneLabel(userAgent: string | undefined): string | null {
  if (!userAgent) return null
  const app = roveAppOf(userAgent)
  const ios = /\b(iPhone|iPad)\b.*? OS (\d+)_(\d+)/.exec(userAgent)
  if (ios) {
    const model = app ? (IPHONE_MODELS[app.model] ?? app.model) : ios[1]
    const os = `${ios[1] === "iPad" ? "iPadOS" : "iOS"} ${app?.os ?? `${ios[2]}.${ios[3]}`}`
    return app ? `${model} · ${os} · Rove app` : `${model} · ${os}`
  }
  const android = /Android (\d+(?:\.\d+)?)/.exec(userAgent)
  return android ? `Android ${android[1]}` : null
}

function usePairedPhones(model: AppModel) {
  const [phones, setPhones] = useState<readonly PairedPhone[]>([])
  const load = useCallback(async () => {
    try {
      setPhones((await model.client.request<{ phones: PairedPhone[] }>("phone.list")).phones)
    } catch {
      // An older bridge has no `phone.list`: no list, as before.
    }
  }, [model])
  useEffect(() => {
    const id = window.setInterval(() => void load(), PHONES_POLL_MS)
    const off = model.client.onOpen(() => void load())
    void load()
    return () => {
      window.clearInterval(id)
      off()
    }
  }, [model, load])
  return { phones, load }
}

function PhoneRow({ phone, model, onForgot }: { phone: PairedPhone; model: AppModel; onForgot: () => void }) {
  const intl = useLocale() === "zh" ? "zh-CN" : "en-US"
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const day = (iso: string) => new Date(iso).toLocaleDateString(intl, { month: "short", day: "numeric" })
  const time = (iso: string) =>
    new Date(iso).toLocaleString(intl, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
  const seen = phone.connected ? c("phoneConnected") : c("phoneLastSeen", { time: time(phone.lastSeenAt) })
  const forget = async () => {
    setBusy(true)
    try {
      await model.client.request("phone.forget", { device: phone.device })
      onForgot()
    } catch (err) {
      toast(c("phoneForgetFailed", { error: errorText(err) }), "error")
    } finally {
      setBusy(false)
      setConfirming(false)
    }
  }
  return (
    <li className="flex flex-col gap-2 py-2.5">
      <div className="flex min-w-0 items-center justify-between gap-3">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className={SETTINGS_NAME}>{phoneLabel(phone.userAgent) ?? c("phoneUnknown")}</span>
          <span className={`${SETTINGS_NOTE} truncate`}>
            <span className={phone.connected ? "text-success" : undefined}>{seen}</span>
            {" · "}
            {c("phonePairedOn", { date: day(phone.pairedAt) })}
            {" · "}
            <span className="font-mono">{roveAppOf(phone.userAgent)?.deviceId ?? phone.device}</span>
          </span>
        </span>
        {!confirming && (
          <Button variant="action" onClick={() => setConfirming(true)}>
            {c("phoneForget")}
          </Button>
        )}
      </div>
      {confirming && (
        <div className={CONFIRM_INLINE}>
          <p>{c("phoneForgetBody")}</p>
          <div className={SETTINGS_ACTIONS}>
            <Button onClick={() => setConfirming(false)}>{t("dialog.cancel")}</Button>
            <Button variant="danger" disabled={busy} onClick={() => void forget()}>
              {c("phoneForget")}
            </Button>
          </div>
        </div>
      )}
    </li>
  )
}

export function PhoneConnector({ model }: { model: AppModel }) {
  const { phones, load } = usePairedPhones(model)
  const [open, setOpen] = useState(false)
  const card = useRef<HTMLDivElement>(null)
  const [pairing, setPairing] = useState<Pairing | null>(null)
  const show = async () => {
    setPairing(null)
    setOpen(true)
    try {
      setPairing(await model.client.request<Pairing>("phone.pair"))
      void load()
    } catch (err) {
      setOpen(false)
      toast(c("phoneFailed", { error: errorText(err) }), "error")
    }
  }
  return (
    <section className="flex flex-col pt-4">
      <h2 className={SETTINGS_GROUP_LABEL}>{c("phone")}</h2>
      <p className={SETTINGS_GROUP_HINT}>{c("phoneHint")}</p>
      <div className={BENTO}>
        <div className={bentoCardClass(true)} ref={card}>
          <div className={CARD_HEAD}>
            <span className={CARD_HEAD_TITLE}>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className={SETTINGS_NAME}>{c("phoneTitle")}</span>
                <span className={SETTINGS_NOTE}>{c("phoneNote")}</span>
              </span>
            </span>
            {open ? (
              <Button onClick={() => setOpen(false)}>{c("phoneHide")}</Button>
            ) : (
              <Button variant="filled" onClick={() => void show()}>
                {c("phoneShow")}
              </Button>
            )}
          </div>
          {/* Opens on the click and closes before the code is dropped, so the card grows and shrinks instead of jumping. */}
          <div
            className={foldClass(open)}
            inert={!open}
            onTransitionEnd={(e) => {
              if (e.target !== e.currentTarget) return
              // The card sits at the bottom of Settings: once grown, bring all of it into view.
              if (open) card.current?.scrollIntoView({ block: "nearest", behavior: "smooth" })
              else setPairing(null)
            }}
          >
            <div className="min-h-0 overflow-hidden">
              <div className="flex flex-wrap items-start gap-4 pt-1">
                {pairing ? (
                  // Black on white whatever the theme: a camera reads a dark-on-light code best.
                  <img
                    className="size-48 flex-none rounded-sm bg-white p-2 motion-safe:animate-qr-in"
                    alt={c("phoneQrAlt")}
                    src={`data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(pairing.link, { blackColor: "#000", whiteColor: "#fff" }))}`}
                  />
                ) : (
                  <output className="flex size-48 flex-none flex-col items-center justify-center gap-2 rounded-sm border-hairline border-dashed border-line text-meta text-muted">
                    <Dots />
                    {c("phoneMaking")}
                  </output>
                )}
                {pairing && (
                  <div className="flex min-w-0 flex-1 flex-col gap-2 text-meta text-muted motion-safe:animate-rise-in">
                    <p>{c("phoneSecret")}</p>
                    <p>{c("phoneDevice", { device: pairing.device })}</p>
                    <div>
                      <Button
                        onClick={() =>
                          navigator.clipboard.writeText(pairing.link).then(
                            () => toast(c("phoneCopied")),
                            () => {},
                          )
                        }
                      >
                        {c("phoneCopy")}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
          {phones.length > 0 && (
            <ul className="m-0 flex list-none flex-col border-t-hairline border-t-line p-0 [&>li+li]:border-t-hairline [&>li+li]:border-t-line">
              {phones.map((phone) => (
                <PhoneRow key={phone.device} phone={phone} model={model} onForgot={() => void load()} />
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}
