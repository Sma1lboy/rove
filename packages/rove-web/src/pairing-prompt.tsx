import { IconDeviceLaptop, IconDeviceMobile } from "@tabler/icons-react"
import { useEffect, useRef, useState } from "react"
import { type PairingRequest, describeAgent } from "rove-bridge/protocol"
import { errorText } from "./dialogs.tsx"
import { t, useLocale } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { phoneLabel } from "./settings-phone-connector.tsx"
import { useStore } from "./store.ts"
import { toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { Fact } from "./ui/fact.tsx"
import {
  PAIR_ACTIONS,
  PAIR_CARD,
  PAIR_CODE,
  PAIR_CODE_BOX,
  PAIR_CODE_NOTE,
  PAIR_FACTS,
  PAIR_ICON,
  PAIR_LEAD,
  PAIR_MORE,
  PAIR_OVERLAY,
  PAIR_TITLE,
} from "./ui/pairing.ts"

const POLL_MS = 3000

export const spacedCode = (verify: string): string => `${verify.slice(0, 3)} ${verify.slice(3)}`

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
    if (id) card.current?.querySelector<HTMLElement>("[data-deny]")?.focus()
  }, [id])
  if (!request) return null
  const agent = describeAgent(request.userAgent)
  const phone = /iPhone|iPad|Android/.test(agent.device)
  const label = phoneLabel(request.userAgent)?.split(" · ")[0] ?? agent.device
  const done = () => setAnswered((old) => [...old, request.id])
  const decide = (allow: boolean) => {
    done()
    model.client.request("pairing.decide", { id: request.id, allow }).catch((err) => {
      setAnswered((old) => old.filter((x) => x !== request.id))
      toast(t("pairing.failed", { error: errorText(err) }), "error")
    })
  }
  const Icon = phone ? IconDeviceMobile : IconDeviceLaptop
  return (
    <div className={PAIR_OVERLAY}>
      <dialog
        ref={card}
        open
        tabIndex={-1}
        className={PAIR_CARD}
        aria-label={t("pairing.title")}
        onKeyDown={(e) => e.key === "Escape" && done()}
      >
        <span className={PAIR_ICON}>
          <Icon className="size-6" aria-hidden="true" />
        </span>
        <h1 className={PAIR_TITLE}>{t("pairing.title")}</h1>
        <p className={PAIR_LEAD}>{t("pairing.lead", { computer: hello?.name ?? hello?.host ?? "" })}</p>
        <div className={PAIR_CODE_BOX}>
          <span className={PAIR_CODE}>{spacedCode(request.verify)}</span>
          <span className={PAIR_CODE_NOTE}>{t("pairing.match")}</span>
        </div>
        <dl className={PAIR_FACTS}>
          <Fact term={t("pairing.device")}>{request.name ? `${request.name} · ${label}` : label}</Fact>
          <Fact term={t("pairing.app")}>{agent.app}</Fact>
          <Fact term={t("pairing.system")}>{agent.system}</Fact>
          <Fact term={t("pairing.network")}>
            {[request.ip, request.place].filter(Boolean).join(" · ") || t("pairing.relay")}
          </Fact>
          <Fact term={t("pairing.requested")}>{new Date(request.requestedAt).toLocaleTimeString()}</Fact>
        </dl>
        <div className={PAIR_ACTIONS}>
          <Button variant="action" data-deny onClick={() => decide(false)}>
            {t("pairing.deny")}
          </Button>
          <Button variant="filled" onClick={() => decide(true)}>
            {t("pairing.allow")}
          </Button>
        </div>
        {waiting.length > 1 && <p className={PAIR_MORE}>{t("pairing.more", { count: waiting.length - 1 })}</p>}
      </dialog>
    </div>
  )
}
