import { type KeyboardEvent, useEffect, useRef, useState } from "react"
import { type PairingRequest, describeAgent } from "rove-bridge/protocol"
import { errorText } from "./dialogs.tsx"
import { t, useLocale } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { phoneLabel } from "./settings-phone-connector.tsx"
import { useStore } from "./store.ts"
import { toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { Fact } from "./ui/fact.tsx"
import { DIALOG_BODY, DIALOG_HEAD, DIALOG_TITLE, OVERLAY, dialogClass } from "./ui/overlay.ts"
import { PairDigits } from "./ui/pair-digits.tsx"
import { PAIR_ADDRESS, PAIR_MORE, PAIR_VERIFY } from "./ui/pairing.ts"
import { ENG_FACTS } from "./ui/settings.ts"
import { ACTIONS, HINT } from "./ui/text.ts"

const POLL_MS = 3000

function usePending(model: AppModel): readonly PairingRequest[] {
  const open = useStore(model.client.conn).state === "open"
  const [pending, setPending] = useState<readonly PairingRequest[]>([])
  useEffect(() => {
    if (!open) return
    const load = () =>
      model.client.request<{ pending: PairingRequest[] }>("pairing.pending").then(
        (reply) => setPending(reply.pending),
        () => {},
      )
    void load()
    const id = window.setInterval(() => document.visibilityState === "visible" && void load(), POLL_MS)
    return () => window.clearInterval(id)
  }, [open, model])
  return pending
}

export function PairingPrompt({ model }: { model: AppModel }) {
  useLocale()
  const pending = usePending(model)
  const hello = useStore(model.client.conn).hello
  const [answered, setAnswered] = useState<readonly string[]>([])
  const card = useRef<HTMLDialogElement>(null)
  const waiting = pending.filter((p) => !answered.includes(p.id))
  const request = waiting[0]
  const id = request?.id
  useEffect(() => {
    if (id) card.current?.focus()
  }, [id])
  if (!request) return null
  const agent = describeAgent(request.userAgent)
  const label = phoneLabel(request.userAgent)?.split(" · ")[0] ?? agent.device
  const device = request.name ?? label
  const from = [request.name ? label : null, agent.app, /\d/.test(agent.system) ? agent.system : null]
  const done = () => setAnswered((old) => [...old, request.id])
  const decide = (allow: boolean) => {
    done()
    model.client.request("pairing.decide", { id: request.id, allow }).catch((err) => {
      setAnswered((old) => old.filter((x) => x !== request.id))
      toast(t("pairing.failed", { error: errorText(err) }), "error")
    })
  }
  const title = t("pairing.title", { device })
  const lead = t("pairing.lead", { computer: hello?.name ?? hello?.host ?? "" })
  const digits = <PairDigits verify={request.verify} label={t("pairing.match")} />
  const facts = (
    <>
      <Fact term={t("pairing.device")}>{from.filter(Boolean).join(" · ")}</Fact>
      <Fact term={t("pairing.network")}>
        {request.place ?? (request.ip ? null : t("pairing.relay"))}
        {request.ip && <span className={PAIR_ADDRESS}>{request.ip}</span>}
      </Fact>
      <Fact term={t("pairing.requested")}>
        {new Date(request.requestedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
      </Fact>
    </>
  )
  const more = waiting.length > 1 && <p className={PAIR_MORE}>{t("pairing.more", { count: waiting.length - 1 })}</p>
  const onKeyDown = (e: KeyboardEvent) => e.key === "Escape" && done()
  return (
    <div className={OVERLAY}>
      <dialog ref={card} open tabIndex={-1} className={dialogClass()} aria-label={title} onKeyDown={onKeyDown}>
        <div className={DIALOG_HEAD}>
          <h1 className={DIALOG_TITLE}>{title}</h1>
        </div>
        <div className={DIALOG_BODY}>
          <p className="text-muted">{lead}</p>
          <div className={PAIR_VERIFY}>
            {digits}
            <span className={HINT}>{t("pairing.match")}</span>
          </div>
          <dl className={ENG_FACTS}>{facts}</dl>
          {more}
          <div className={ACTIONS}>
            <Button onClick={() => decide(false)}>{t("pairing.deny")}</Button>
            <Button variant="filled" onClick={() => decide(true)}>
              {t("pairing.allow")}
            </Button>
          </div>
        </div>
      </dialog>
    </div>
  )
}
