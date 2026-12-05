import { useCallback, useEffect, useRef, useState } from "react"
import { type PairedPhone, describeAgent, roveAppOf } from "rove-bridge/protocol"
import { renderSVG } from "uqr"
import { errorText } from "./dialogs.tsx"
import { t, useLocale } from "./i18n/index.ts"
import { useNarrow } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import {
  PhoneConfirmSheet,
  PhoneConnectorActionRow,
  PhoneConnectorHeader,
  PhoneConnectorLink,
  PhoneConnectorSection,
  PhoneConnectorStackRow,
} from "./ui/connectors-phone.tsx"
import { Dots } from "./ui/dots.tsx"
import { PAIR_SHORT_CODE } from "./ui/pairing.ts"
import { PhoneGroup } from "./ui/phone.tsx"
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
  readonly code?: string
  readonly server?: string
  readonly link: string
  readonly device: string
}

const PHONES_POLL_MS = 5000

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

function deviceLabel(userAgent: string | undefined): string | null {
  if (!userAgent) return null
  const agent = describeAgent(userAgent)
  return phoneLabel(userAgent) ?? `${agent.device} · ${agent.app}`
}

function usePairedPhones(model: AppModel) {
  const [phones, setPhones] = useState<readonly PairedPhone[]>([])
  const load = useCallback(async () => {
    try {
      setPhones((await model.client.request<{ phones: PairedPhone[] }>("phone.list")).phones)
    } catch {}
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
  const narrow = useNarrow()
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
  const deviceId = roveAppOf(phone.userAgent)?.deviceId ?? phone.device
  if (narrow) {
    return (
      <>
        <PhoneConnectorStackRow
          label={
            <span className="font-sans text-body font-medium text-ink">
              {deviceLabel(phone.userAgent) ?? c("phoneUnknown")}
            </span>
          }
          trailing={
            <PhoneConnectorLink tone="danger" disabled={busy} onClick={() => setConfirming(true)}>
              {c("phoneForget")}
            </PhoneConnectorLink>
          }
        >
          <p className="m-0 font-sans text-meta text-muted">
            <span className={phone.connected ? "text-success" : undefined}>{seen}</span>
            {" · "}
            {c("phonePairedOn", { date: day(phone.pairedAt) })}
          </p>
          <p className="m-0 font-mono text-meta text-subtle">{deviceId}</p>
        </PhoneConnectorStackRow>
        {confirming && (
          <PhoneConfirmSheet
            title={deviceLabel(phone.userAgent) ?? c("phoneUnknown")}
            body={c("phoneForgetBody")}
            confirmLabel={c("phoneForget")}
            cancelLabel={t("dialog.cancel")}
            busy={busy}
            onConfirm={() => void forget()}
            onClose={() => setConfirming(false)}
          />
        )}
      </>
    )
  }
  return (
    <li className="flex flex-col gap-2 py-2.5">
      <div className="flex min-w-0 items-center justify-between gap-3">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className={SETTINGS_NAME}>{deviceLabel(phone.userAgent) ?? c("phoneUnknown")}</span>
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
  const narrow = useNarrow()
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
  if (narrow) {
    return (
      <PhoneConnectorSection label={c("phone")} hint={c("phoneHint")}>
        <PhoneGroup>
          <PhoneConnectorHeader title={c("phoneTitle")} note={c("phoneNote")} />
          {open && (
            <div className="flex flex-col items-center gap-3 px-3 py-3 text-center">
              {pairing ? (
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
                <div className="flex w-full min-w-0 flex-col items-center gap-2 text-meta text-muted motion-safe:animate-rise-in">
                  {pairing.code && (
                    <p className="m-0 flex flex-col items-center gap-0.5">
                      <span>{c("phoneCode", { host: pairing.server ? new URL(pairing.server).host : "" })}</span>
                      <span className={PAIR_SHORT_CODE}>
                        {pairing.code.slice(0, 4)}-{pairing.code.slice(4)}
                      </span>
                    </p>
                  )}
                  <p className="m-0">{c("phoneSecret")}</p>
                  <p className="m-0">{c("phoneDevice", { device: pairing.device })}</p>
                  <PhoneConnectorLink
                    onClick={() =>
                      navigator.clipboard.writeText(pairing.link).then(
                        () => toast(c("phoneCopied")),
                        () => {},
                      )
                    }
                  >
                    {c("phoneCopy")}
                  </PhoneConnectorLink>
                </div>
              )}
            </div>
          )}
          <PhoneConnectorActionRow tone="accent" onClick={() => (open ? setOpen(false) : void show())}>
            {open ? c("phoneHide") : c("phoneShow")}
          </PhoneConnectorActionRow>
          {phones.map((phone) => (
            <PhoneRow key={phone.device} phone={phone} model={model} onForgot={() => void load()} />
          ))}
        </PhoneGroup>
      </PhoneConnectorSection>
    )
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
          <div
            className={foldClass(open)}
            inert={!open}
            onTransitionEnd={(e) => {
              if (e.target !== e.currentTarget) return
              if (open) card.current?.scrollIntoView({ block: "nearest", behavior: "smooth" })
              else setPairing(null)
            }}
          >
            <div className="min-h-0 overflow-hidden">
              <div className="flex flex-wrap items-start gap-4 pt-1">
                {pairing ? (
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
                    {pairing.code && (
                      <p className="flex flex-col gap-0.5">
                        <span>{c("phoneCode", { host: pairing.server ? new URL(pairing.server).host : "" })}</span>
                        <span className={PAIR_SHORT_CODE}>
                          {pairing.code.slice(0, 4)}-{pairing.code.slice(4)}
                        </span>
                      </p>
                    )}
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
