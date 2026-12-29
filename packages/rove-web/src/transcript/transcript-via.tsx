import type { MessageVia } from "@sma1lboy/rove-core/types/engine.ts"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { CONN_ICON } from "../connectors/connector-icon.ts"
import { t } from "../i18n/index.ts"
import { ChannelMark } from "../inbox/channel-mark.tsx"
import { channelNow } from "../inbox/channel-now.ts"
import type { AppModel } from "../model.ts"
import { useStore } from "../store.ts"
import { AttachThumbs } from "../ui/chat/attach-thumbs.tsx"
import * as s from "../ui/chat/transcript.ts"
import { ReplyMarkdown } from "./decode-text.tsx"
import type { ToolLine } from "./transcript-data.ts"
import { storedFile } from "./uploads/refs.ts"

export function FileThumbs({ paths }: { paths: readonly string[] }) {
  return (
    <div className={s.CHAT_IMAGES} data-tp-part="entry-files">
      <AttachThumbs items={paths.map((path) => ({ id: path, name: storedFile(path).name }))} />
    </div>
  )
}

function InboxVia({ model, via, at }: { model: AppModel; via: MessageVia & { connector: "inbox" }; at?: string }) {
  const now = channelNow(useStore(model.inboxChannels), { id: via.tokenId, createdAt: via.channelCreatedAt }, at)
  const name = now?.name ?? via.sender
  return (
    <span className={s.CHAT_VIA_CHANNEL} data-tp-part="entry-via" data-owner={false} title={name}>
      <ChannelMark model={model} icon={now ? now.icon : via.icon} />
      <span className="sr-only">{t("transcript.cardVia.inbox")}: </span>
      <span className="truncate">{name}</span>
    </span>
  )
}

export interface TranscriptPerspective {
  readonly role: "owner" | "participant" | "guest"
  readonly id?: string
  readonly name?: string
  readonly hostName?: string
}

export function OwnerLabel({ hostName }: { hostName?: string }) {
  return (
    <span
      className={s.CHAT_VIA}
      data-tp-part="entry-via"
      data-owner={true}
      data-align-skip="right-aligned: its left edge follows the text width"
    >
      <Icon name="shield-lock" />
      <span className={s.CHAT_VIA_WHO}>{t("transcript.viaOwner")}</span>
      {hostName && (
        <>
          <span aria-hidden="true">·</span>
          <span className="truncate">{hostName}</span>
        </>
      )}
    </span>
  )
}

export function ViaLabel({
  model,
  via,
  at,
  perspective,
}: {
  model: AppModel
  via: MessageVia
  at?: string
  perspective?: TranscriptPerspective
}) {
  if (via.connector === "inbox") return <InboxVia model={model} via={via} at={at} />
  const isMe =
    via.connector === "participant" && perspective?.role === "participant" && perspective.id === via.participantId
  const icon =
    via.connector === "mod"
      ? "puzzle"
      : via.connector === "participant" || via.connector === "guest" || via.connector === "page"
        ? "users-group"
        : CONN_ICON[via.connector]
  return (
    <span
      className={s.CHAT_VIA}
      data-tp-part="entry-via"
      data-owner={isMe || via.owner}
      data-participant={via.connector === "participant" ? via.participantId : undefined}
      data-align-skip="right-aligned: its left edge follows the text width"
    >
      {!via.owner && via.connector !== "mod" && (via.connector !== "guest" || via.sender) && (
        <>
          <span className={s.CHAT_VIA_WHO} title={via.sender}>
            {via.sender ?? t("transcript.viaSomeone")}
          </span>
          <span aria-hidden="true">·</span>
        </>
      )}
      <Icon name={icon} />
      {via.connector === "mod" ? (
        <span className={s.CHAT_VIA_WHO} title={via.modId}>
          {via.sender}
        </span>
      ) : isMe ? (
        t("transcript.viaYou")
      ) : (
        t(`transcript.cardVia.${via.connector}`)
      )}
    </span>
  )
}

const same = (text: string): string => text.replace(/\s+/g, " ").trim()

export function SentReplies({ sent, said }: { sent: readonly ToolLine[]; said: string }) {
  const connectors = [...new Set(sent.flatMap((tool) => (tool.reply ? [tool.reply.connector] : [])))]
  return (
    <>
      {sent
        .filter((tool) => tool.reply?.files || same(tool.reply?.text ?? "") !== same(said))
        .map((tool) => (
          <div key={tool.callId} className={s.CHAT_SAID} data-tp-part="entry-reply">
            {tool.reply?.text && <ReplyMarkdown typing={false} cards={false} source={tool.reply.text} />}
            {tool.reply?.files && <FileThumbs paths={tool.reply.files} />}
          </div>
        ))}
      {connectors.map((connector) => {
        return (
          <span key={connector} className={s.CHAT_SENT} data-tp-part="entry-sent">
            <Icon name={CONN_ICON[connector]} />
            {t("transcript.sentVia", { via: t(`transcript.cardVia.${connector}`) })}
          </span>
        )
      })}
    </>
  )
}
