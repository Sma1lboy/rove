import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useOverlayLayer } from "@sma1lboy/rove-ui/dialog-parts/layer.ts"
import {
  ACTIONS,
  DIALOG_BODY,
  DIALOG_HEAD,
  DIALOG_TITLE,
  OVERLAY,
  dialogClass,
} from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { FACTS, Fact } from "@sma1lboy/rove-ui/facts.tsx"
import { PairDigits } from "@sma1lboy/rove-ui/pair-digits.tsx"
import { type KeyboardEvent, useEffect, useRef, useState } from "react"
import { type PairingRequest, describeAgent } from "rove-bridge/protocol"
import { t, useLocale } from "../i18n/index.ts"
import { everyVisible } from "../lib/every-visible.ts"
import { clock } from "../lib/when.ts"
import type { AppModel } from "../model.ts"
import { phoneLabel } from "../rail/phone-label.ts"
import { useStore } from "../store.ts"
import { toast } from "../ui.ts"
import { HINT } from "../ui/controls/text.ts"
import { PAIR_ADDRESS, PAIR_MORE, PAIR_VERIFY } from "../ui/pages/pairing.ts"

const POLL_MS = 3000
const PUSHED_POLL_MS = 60_000

function usePending(model: AppModel): readonly PairingRequest[] {
  const open = useStore(model.client.conn).state === "open"
  const [pending, setPending] = useState<readonly PairingRequest[]>([])
  const [pushed, setPushed] = useState(false)
  useEffect(() => {
    if (!open) return
    const load = () =>
      model.client.request<{ pending: PairingRequest[]; pushed?: boolean }>("pairing.pending").then(
        (reply) => {
          setPending((old) => (old.length === 0 && reply.pending.length === 0 ? old : reply.pending))
          setPushed(reply.pushed === true)
        },
        () => {},
      )
    void load()
    const offPush = model.client.on("pairing", () => void load())
    const offPoll = everyVisible(pushed ? PUSHED_POLL_MS : POLL_MS, () => void load())
    return () => {
      offPush()
      offPoll()
    }
  }, [open, model, pushed])
  return pending
}

export function PairingPrompt({ model }: { model: AppModel }) {
  useLocale()
  const pending = usePending(model)
  const hello = useStore(model.client.conn).hello
  const [answered, setAnswered] = useState<readonly string[]>([])
  const card = useRef<HTMLDialogElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const waiting = pending.filter((p) => !answered.includes(p.id))
  const request = waiting[0]
  useOverlayLayer(wrap, request !== undefined)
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
      <Fact term={t("pairing.requested")}>{clock(request.requestedAt)}</Fact>
    </>
  )
  const more = waiting.length > 1 && <p className={PAIR_MORE}>{t("pairing.more", { count: waiting.length - 1 })}</p>
  const onKeyDown = (e: KeyboardEvent) => e.key === "Escape" && done()
  return (
    <div ref={wrap} className={OVERLAY}>
      <dialog ref={card} open tabIndex={-1} className={dialogClass()} aria-label={title} onKeyDown={onKeyDown}>
        <div className={DIALOG_HEAD}>
          <h1 className={DIALOG_TITLE}>{title}</h1>
        </div>
        <div className={DIALOG_BODY}>
          <p className="text-muted-foreground">{lead}</p>
          <div className={PAIR_VERIFY}>
            {digits}
            <span className={HINT}>{t("pairing.match")}</span>
          </div>
          <dl className={FACTS}>{facts}</dl>
          {more}
          <div className={ACTIONS}>
            <Button onClick={() => decide(false)}>{t("pairing.deny")}</Button>
            <Button tone="primary" onClick={() => decide(true)}>
              {t("pairing.allow")}
            </Button>
          </div>
        </div>
      </dialog>
    </div>
  )
}
