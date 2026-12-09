import type { DraftCard } from "@sma1lboy/rove-core/cards/cards.ts"
import { useState } from "react"
import { t } from "../i18n/index.ts"
import { toast } from "../ui.ts"
import { Button } from "../ui/button.tsx"
import { Swap } from "../ui/motion.tsx"
import { Segmented } from "../ui/segmented.tsx"
import * as s from "../ui/transcript.ts"
import { useCardHost } from "./card-host.tsx"

type Sent = "no" | "sending" | "asked" | "failed"

export function DraftCardView({ card, live }: { card: DraftCard | null; live: boolean }) {
  const host = useCardHost()
  const [at, setAt] = useState(0)
  const [sent, setSent] = useState<Sent>("no")
  const variants = card?.variants ?? []
  const index = Math.min(at, Math.max(0, variants.length - 1))
  const draft = variants[index]
  const whole = draft ? `${draft.subject ? `${draft.subject}\n\n` : ""}${draft.text}` : ""
  const via = card?.send && host?.connected(card.send.via) ? card.send : null
  const copy = () =>
    void navigator.clipboard.writeText(whole).then(
      () => toast(t("transcript.copied")),
      () => toast(t("menu.copyFailed"), "error"),
    )
  const send = () => {
    if (!via || !host || !draft) return
    setSent("sending")
    const name = t(`transcript.cardVia.${via.via}`)
    host.send(t("transcript.cardSendPrompt", { via: name, to: via.to, text: whole })).then(
      () => setSent("asked"),
      () => setSent("failed"),
    )
  }
  return (
    <section className={live ? s.CARD_LIVE : s.CARD} data-card="draft" data-card-live={live ? "" : undefined}>
      <div className={s.CARD_HEAD}>
        {card?.title || !live ? (
          <p className={s.CARD_TITLE}>{card?.title || t("transcript.cardDraft")}</p>
        ) : (
          <span className={s.CARD_TITLE_PENDING} />
        )}
        {variants.length > 1 ? (
          <Segmented
            label={t("transcript.cardVersion")}
            value={index}
            picks={variants.map((v, i) => ({ value: i, label: v.label || String.fromCharCode(65 + i) }))}
            onPick={(next) => {
              setAt(next)
              setSent("no")
            }}
          />
        ) : null}
      </div>
      <Swap on={index} className={`block ${s.CARD_DRAFT}`}>
        {draft?.subject ? <p className={s.CARD_DRAFT_SUBJECT}>{draft.subject}</p> : null}
        <p className={s.CARD_DRAFT_TEXT}>{draft?.text}</p>
      </Swap>
      {card?.more ? <p className={s.CARD_NOTE}>{t("transcript.cardMoreVersions", { n: card.more })}</p> : null}
      <div className={s.CARD_FOOT}>
        <Button disabled={!draft || live} onClick={copy}>
          {t("transcript.copy")}
        </Button>
        {via ? (
          <Button variant="filled" disabled={live || sent === "sending" || sent === "asked"} onClick={send}>
            {sent === "asked"
              ? t("transcript.cardSendAsked")
              : t("transcript.cardSend", { via: t(`transcript.cardVia.${via.via}`), to: via.to })}
          </Button>
        ) : null}
        {sent === "failed" ? <span className={s.CARD_FOOT_ERROR}>{t("transcript.cardSendFailed")}</span> : null}
      </div>
    </section>
  )
}
