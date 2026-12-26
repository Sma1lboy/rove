import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CardHead } from "@sma1lboy/rove-ui/card-head.tsx"
import { cn } from "@sma1lboy/rove-ui/cn.ts"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Arrive } from "@sma1lboy/rove-ui/motion.tsx"
import { PhoneGroup } from "@sma1lboy/rove-ui/phone.tsx"
import { SETTINGS_NAME, SETTINGS_NOTE } from "@sma1lboy/rove-ui/settings-recipes.ts"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { type PairedPhone, describeAgent, roveAppOf } from "rove-bridge/protocol"
import { renderSVG } from "uqr"
import { t, useLocale } from "../i18n/index.ts"
import { useRemembered } from "../lib/remembered.ts"
import { day, dayClock, dayWithYear, needsYear } from "../lib/when.ts"
import type { AppModel } from "../model.ts"
import { phoneLabel } from "../rail/phone-label.ts"
import { useNarrow } from "../shell/layout.ts"
import { toast } from "../ui.ts"
import { ConfirmInline } from "../ui/controls/confirm-inline.tsx"
import { CopiedLabel, CopiedNote, CopyButton, useCopied, writeClipboard } from "../ui/controls/copy-button.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"
import { ON_WHITE } from "../ui/media.ts"
import {
  PairCodeButton,
  PhoneConnectorActionRow,
  PhoneConnectorHeader,
  PhoneConnectorLink,
  PhoneConnectorSection,
  PhoneConnectorStackRow,
} from "../ui/pages/connectors-phone.tsx"
import { CONNECTOR_ACTIONS } from "../ui/pages/connectors.ts"
import { bentoCardClass, foldClass } from "../ui/pages/settings.ts"
import { CardFold } from "../ui/pages/showcase.tsx"

const c = (key: string, params?: Record<string, string | number>): string => t(`settings.connectors.${key}`, params)

interface Pairing {
  readonly code?: string
  readonly server?: string
  readonly link: string
  readonly device: string
}

const PHONES_POLL_MS = 5000
const PUSHED_POLL_MS = 60_000

export { phoneLabel }

function deviceLabel(userAgent: string | undefined): string | null {
  if (!userAgent) return null
  const agent = describeAgent(userAgent)
  return phoneLabel(userAgent) ?? `${agent.device} · ${agent.app}`
}

function usePairedPhones(model: AppModel) {
  const [cue, setCue] = useState(0)
  const [poll, setPoll] = useState(PHONES_POLL_MS)
  const read = useRemembered<{ phones: PairedPhone[]; pushed?: boolean }>(model, "phone.list", undefined, { poll, cue })
  const pushed = !read.stale && read.value?.pushed === true
  useEffect(() => setPoll(pushed ? PUSHED_POLL_MS : PHONES_POLL_MS), [pushed])
  useEffect(() => model.client.on("phones", () => setCue((n) => n + 1)), [model])
  return { phones: read.value?.phones ?? null, failed: read.failed ? (read.error ?? "") : null, load: read.reload }
}

function PhoneRow({ phone, model, onForgot }: { phone: PairedPhone; model: AppModel; onForgot: () => void }) {
  const narrow = useNarrow()
  useLocale()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const seen = phone.connected
    ? c("phoneConnected")
    : c("phoneLastSeen", { time: dayClock(phone.lastSeenAt, needsYear(phone.lastSeenAt)) })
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
          <p className="m-0 font-sans text-meta text-muted-foreground">
            <span className={phone.connected ? "text-success" : undefined}>{seen}</span>
            {" · "}
            {c("phonePairedOn", {
              date: needsYear(phone.pairedAt) ? dayWithYear(phone.pairedAt) : day(phone.pairedAt),
            })}
          </p>
          <p className="m-0 font-mono text-meta text-subtle">{deviceId}</p>
        </PhoneConnectorStackRow>
        {confirming && (
          <ConfirmInline
            title={deviceLabel(phone.userAgent) ?? c("phoneUnknown")}
            body={c("phoneForgetBody")}
            action={c("phoneForget")}
            busy={busy}
            onConfirm={() => void forget()}
            onCancel={() => setConfirming(false)}
          />
        )}
      </>
    )
  }
  return (
    <li className="flex flex-col gap-2 py-2">
      <div className="flex min-w-0 items-center justify-between gap-3">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className={SETTINGS_NAME}>{deviceLabel(phone.userAgent) ?? c("phoneUnknown")}</span>
          <span className={`${SETTINGS_NOTE} truncate`}>
            <span className={phone.connected ? "text-success" : undefined}>{seen}</span>
            {" · "}
            {c("phonePairedOn", {
              date: needsYear(phone.pairedAt) ? dayWithYear(phone.pairedAt) : day(phone.pairedAt),
            })}
            {" · "}
            <span className="font-mono">{roveAppOf(phone.userAgent)?.deviceId ?? phone.device}</span>
          </span>
        </span>
        {!confirming && (
          <Button variant="linkDanger" className="flex-none" onClick={() => setConfirming(true)}>
            {c("phoneForget")}
          </Button>
        )}
      </div>
      {confirming && (
        <ConfirmInline
          body={c("phoneForgetBody")}
          action={c("phoneForget")}
          busy={busy}
          onCancel={() => setConfirming(false)}
          onConfirm={() => void forget()}
        />
      )}
    </li>
  )
}

function PairCode({ pairing, narrow = false }: { pairing: Pairing; narrow?: boolean }) {
  const copy = (text: string, done: string) =>
    void writeClipboard(text).then((ok) => (ok ? toast(done) : toast(t("menu.copyFailed"), "error")))
  const code = pairing.code ? `${pairing.code.slice(0, 4)}-${pairing.code.slice(4)}` : null
  const link = useCopied()
  return (
    <div className={cn("flex flex-col gap-0.5", narrow && "items-center")}>
      {code && <span>{c("phoneCode", { host: pairing.server ? new URL(pairing.server).host : "" })}</span>}
      <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1", narrow && "justify-center")}>
        {code && (
          <PairCodeButton label={c("phoneCodeCopy")} onClick={() => copy(code, c("phoneCodeCopied"))}>
            {code}
          </PairCodeButton>
        )}
        {narrow ? (
          <>
            <PhoneConnectorLink onClick={() => void link.copy(pairing.link)}>
              <CopiedLabel done={link.done}>{c("phoneCopy")}</CopiedLabel>
            </PhoneConnectorLink>
            <CopiedNote done={link.done} />
          </>
        ) : (
          <CopyButton label={c("phoneCopy")} text={pairing.link}>
            {c("phoneCopy")}
          </CopyButton>
        )}
      </div>
    </div>
  )
}

export function PhoneConnector({ model, example }: { model: AppModel; example?: ReactNode }) {
  const narrow = useNarrow()
  const { phones, failed, load } = usePairedPhones(model)
  const [open, setOpen] = useState(false)
  const card = useRef<HTMLDivElement>(null)
  const [pairing, setPairing] = useState<Pairing | null>(null)
  const showExample = !open && !phones?.length
  const show = async () => {
    setPairing(null)
    setOpen(true)
    try {
      setPairing(await model.client.request<Pairing>("phone.pair"))
      load()
    } catch (err) {
      setOpen(false)
      toast(c("phoneFailed", { error: errorText(err) }), "error")
    }
  }
  if (narrow) {
    return (
      <PhoneConnectorSection>
        <PhoneGroup>
          <PhoneConnectorHeader
            icon={<Icon name="device-mobile" size="xl" />}
            title={c("phone")}
            note={c("phoneNote")}
          />
          {example && (
            <CardFold open={showExample} row>
              {example}
            </CardFold>
          )}
          {open && (
            <Arrive fresh plain leave={() => true}>
              <div className="flex flex-col items-center gap-3 px-3 py-3 text-center">
                {pairing ? (
                  <img
                    className={`size-48 flex-none rounded-overlay p-2 motion-safe:animate-qr-in ${ON_WHITE}`}
                    alt={c("phoneQrAlt")}
                    src={`data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(pairing.link, { blackColor: "#000", whiteColor: "#fff" }))}`}
                  />
                ) : (
                  <output className="flex size-48 flex-none flex-col items-center justify-center gap-2 rounded-overlay bg-inset text-meta text-muted-foreground">
                    <Dots />
                    {c("phoneMaking")}
                  </output>
                )}
                {pairing && (
                  <div className="flex w-full min-w-0 flex-col items-center gap-2 text-meta text-muted-foreground motion-safe:animate-rise-in">
                    <PairCode pairing={pairing} narrow />
                    <p className="m-0">{c("phoneSecret")}</p>
                    <p className="m-0">{c("phoneDevice", { device: pairing.device })}</p>
                  </div>
                )}
              </div>
            </Arrive>
          )}
          <PhoneConnectorActionRow tone="accent" onClick={() => (open ? setOpen(false) : void show())}>
            {open ? c("phoneHide") : c("phoneShow")}
          </PhoneConnectorActionRow>
          {phones === null && (
            <SectionPending
              failed={failed !== null}
              error={failed ?? ""}
              rows={1}
              row="h-14"
              className="px-3"
              onRetry={() => load()}
            />
          )}
          {phones?.map((phone) => (
            <div key={phone.device} className={staleClass(false)}>
              <PhoneRow phone={phone} model={model} onForgot={() => load()} />
            </div>
          ))}
        </PhoneGroup>
      </PhoneConnectorSection>
    )
  }
  return (
    <section>
      <div className={bentoCardClass()} ref={card}>
        <CardHead mark={<Icon name="device-mobile" size="xl" />} name={c("phone")} note={c("phoneNote")} />
        {example && <CardFold open={showExample}>{example}</CardFold>}
        <div className={CONNECTOR_ACTIONS}>
          {open ? (
            <Button onClick={() => setOpen(false)}>{c("phoneHide")}</Button>
          ) : (
            <Button tone="primary" onClick={() => void show()}>
              {c("phoneShow")}
            </Button>
          )}
          <span className={SETTINGS_NOTE}>{c("phoneApprove")}</span>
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
                  className={`size-48 flex-none rounded-overlay p-2 motion-safe:animate-qr-in ${ON_WHITE}`}
                  alt={c("phoneQrAlt")}
                  src={`data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(pairing.link, { blackColor: "#000", whiteColor: "#fff" }))}`}
                />
              ) : (
                <output className="flex size-48 flex-none flex-col items-center justify-center gap-2 rounded-overlay bg-inset text-meta text-muted-foreground">
                  <Dots />
                  {c("phoneMaking")}
                </output>
              )}
              {pairing && (
                <div className="flex min-w-0 flex-1 flex-col gap-2 text-meta text-muted-foreground motion-safe:animate-rise-in">
                  <PairCode pairing={pairing} />
                  <p>{c("phoneSecret")}</p>
                  <p>{c("phoneDevice", { device: pairing.device })}</p>
                </div>
              )}
            </div>
          </div>
        </div>
        {phones === null && (
          <SectionPending failed={failed !== null} error={failed ?? ""} rows={1} row="h-14" onRetry={() => load()} />
        )}
        {phones && phones.length > 0 && (
          <ul
            className={`m-0 flex list-none flex-col border-t-hairline border-t-line p-0 [&>li+li]:border-t-hairline [&>li+li]:border-t-line ${staleClass(false)}`}
          >
            {phones.map((phone) => (
              <PhoneRow key={phone.device} phone={phone} model={model} onForgot={() => load()} />
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
