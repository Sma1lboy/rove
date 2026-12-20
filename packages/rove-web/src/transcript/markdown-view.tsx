import type { CardKind } from "@sma1lboy/rove-core/cards/cards.ts"
import { CardView } from "../cards/card-view.tsx"
import { MarkdownBody } from "./markdown/markdown-body.tsx"

export {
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
  cards = false,
}: { source: string; needle?: string; rise?: boolean; cards?: boolean }) {
  return <MarkdownBody source={source} needle={needle} rise={rise} renderCard={cards ? renderCard : undefined} />
}
