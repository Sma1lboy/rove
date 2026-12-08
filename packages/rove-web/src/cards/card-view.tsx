import { type CardKind, readCard } from "@sma1lboy/rove-core/cards/cards.ts"
import { useMemo } from "react"
import { t } from "../i18n/index.ts"
import * as s from "../ui/transcript.ts"
import { ChartCardView } from "./chart-card.tsx"

export function CardView({ kind, body, open }: { kind: CardKind; body: string; open: boolean }) {
  const data = useMemo(() => readCard(kind, body, open), [kind, body, open])
  if (!data && !open) {
    return (
      <>
        <pre className={s.MD_PRE}>
          <code className="font-mono">{body}</code>
        </pre>
        <p className={s.CARD_NOTE}>{t("transcript.cardBad")}</p>
      </>
    )
  }
  return <ChartCardView card={data?.card ?? null} live={open} />
}
