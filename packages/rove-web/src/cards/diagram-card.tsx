import type { DiagramBox, DiagramCard } from "@sma1lboy/rove-core/cards/cards.ts"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Fragment } from "react"
import { t } from "../i18n/index.ts"
import * as s from "../ui/chat/transcript.ts"

function Box({ box, className }: { box: DiagramBox; className: string }) {
  return (
    <div className={className}>
      {box.title ? <p className={s.DIAGRAM_TITLE}>{box.title}</p> : null}
      {box.text ? <p className={s.DIAGRAM_TEXT}>{box.text}</p> : null}
    </div>
  )
}

export function DiagramCardView({ card, live }: { card: DiagramCard | null; live: boolean }) {
  const layers = card?.layers ?? []
  return (
    <section className={live ? s.CARD_LIVE : s.CARD} data-card="diagram" data-card-live={live ? "" : undefined}>
      <div className={s.CARD_HEAD}>
        {card?.title || !live ? (
          <p className={s.CARD_TITLE}>{card?.title || t("transcript.cardDiagram")}</p>
        ) : (
          <span className={s.CARD_TITLE_PENDING} />
        )}
      </div>
      <div className={live ? s.DIAGRAM_LIVE : s.DIAGRAM}>
        {layers.map((layer, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: layers only ever grow at the end
          <Fragment key={i}>
            {i > 0 && card?.arrows ? <Mark is="down" className={s.DIAGRAM_ARROW} /> : null}
            {"items" in layer ? (
              <div className={s.DIAGRAM_GROUP}>
                {layer.items.map((item, n) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: items only ever grow at the end
                  <Box key={n} box={item} className={s.DIAGRAM_ITEM} />
                ))}
              </div>
            ) : (
              <Box box={layer} className={i === 0 ? s.DIAGRAM_BOX_FIRST : s.DIAGRAM_BOX} />
            )}
          </Fragment>
        ))}
      </div>
    </section>
  )
}
