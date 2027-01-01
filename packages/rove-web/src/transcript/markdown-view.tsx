import type { CardKind } from "@sma1lboy/rove-core/cards/cards.ts"
import type { Ref } from "react"
import { CardView } from "../cards/card-view.tsx"
import { MarkdownBody } from "./markdown/markdown-body.tsx"

export {
  RISE_MS,
  ImagesContext,
  MentionsContext,
  markText,
  risePieces,
  riseText,
  settleRiseByClock,
} from "./markdown/markdown-body.tsx"

const renderCard = (kind: CardKind, body: string, open: boolean) => <CardView kind={kind} body={body} open={open} />

export function MarkdownView({
  source,
  needle = "",
  rise = false,
  box,
  cards = false,
}: { source: string; needle?: string; rise?: boolean; box?: Ref<HTMLDivElement>; cards?: boolean }) {
  return (
    <MarkdownBody source={source} needle={needle} rise={rise} box={box} renderCard={cards ? renderCard : undefined} />
  )
}
