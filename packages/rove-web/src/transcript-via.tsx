import type { MessageVia } from "@sma1lboy/rove-core/types/engine.ts"
import { CONN_ICON } from "./connector-icon.ts"
import { ReplyMarkdown } from "./decode-text.tsx"
import { t } from "./i18n/index.ts"
import type { ToolLine } from "./transcript-data.ts"
import * as s from "./ui/transcript.ts"

export function ViaLabel({ via }: { via: MessageVia }) {
  const Icon = CONN_ICON[via.connector]
  return (
    <span
      className={s.CHAT_VIA}
      data-tp-part="entry-via"
      data-owner={via.owner}
      data-align-skip="right-aligned: its left edge follows the text width"
    >
      {!via.owner && (
        <>
          <span className={s.CHAT_VIA_WHO}>{via.sender ?? t("transcript.viaSomeone")}</span>
          <span aria-hidden="true">·</span>
        </>
      )}
      <Icon className={s.CHAT_VIA_ICON} aria-hidden="true" />
      {t(`transcript.cardVia.${via.connector}`)}
    </span>
  )
}

const same = (text: string): string => text.replace(/\s+/g, " ").trim()

export function SentReplies({ sent, said }: { sent: readonly ToolLine[]; said: string }) {
  const connectors = [...new Set(sent.flatMap((tool) => (tool.reply ? [tool.reply.connector] : [])))]
  return (
    <>
      {sent
        .filter((tool) => same(tool.reply?.text ?? "") !== same(said))
        .map((tool) => (
          <div key={tool.callId} className={s.CHAT_SAID} data-tp-part="entry-reply">
            <ReplyMarkdown typing={false} cards={false} source={tool.reply?.text ?? ""} />
          </div>
        ))}
      {connectors.map((connector) => {
        const Icon = CONN_ICON[connector]
        return (
          <span key={connector} className={s.CHAT_SENT} data-tp-part="entry-sent">
            <Icon className={s.CHAT_VIA_ICON} aria-hidden="true" />
            {t("transcript.sentVia", { via: t(`transcript.cardVia.${connector}`) })}
          </span>
        )
      })}
    </>
  )
}
