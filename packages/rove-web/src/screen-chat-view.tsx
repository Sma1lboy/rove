/** The live blocks under the Chat tab's history: the engine's screen, drawn as messages. */

import type {
  ScreenBlock,
  ScreenChat,
  ScreenInline,
  ScreenMenu,
  ScreenPart,
} from "@sma1lboy/rove-core/types/screen-chat.ts"
import { t } from "./i18n/index.ts"
import { Button } from "./ui/button.tsx"
import * as s from "./ui/transcript.ts"

function Inline({ inline }: { inline: readonly ScreenInline[] }) {
  return (
    <>
      {inline.map((piece, i) =>
        piece.code ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of one fixed line
          <code key={i} className={s.MD_CODE}>
            {piece.text}
          </code>
        ) : piece.bold ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of one fixed line
          <strong key={i}>{piece.text}</strong>
        ) : (
          piece.text
        ),
      )}
    </>
  )
}

function Part({ part }: { part: ScreenPart }) {
  if (part.kind === "quote")
    return (
      <blockquote className={s.MD_QUOTE}>
        <Inline inline={part.inline} />
      </blockquote>
    )
  // A line that is bold from end to end is the engine's heading.
  if (part.kind === "para" && part.inline.length === 1 && part.inline[0]?.bold)
    return <p className={s.MD_H}>{part.inline[0].text}</p>
  if (part.kind === "para")
    return (
      <p className={s.MD_P}>
        <Inline inline={part.inline} />
      </p>
    )
  if (part.kind === "item")
    return (
      <p className={s.LIVE_ITEM} style={{ paddingLeft: `${part.depth * 16}px` }}>
        <span className={s.LIVE_ITEM_MARK}>{part.marker === "-" ? "•" : part.marker}</span>
        <span className="min-w-0">
          <Inline inline={part.inline} />
        </span>
      </p>
    )
  if (part.kind === "code") return <pre className={s.MD_PRE}>{part.lines.join("\n")}</pre>
  const [head, ...body] = part.rows
  return (
    <table className={s.MD_TABLE}>
      <thead>
        <tr>
          {head?.map((cell, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a table's columns keep their order
            <th key={i} className={s.MD_CELL}>
              <Inline inline={cell} />
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {body.map((row, y) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a table's rows keep their order
          <tr key={y}>
            {row.map((cell, x) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a table's columns keep their order
              <td key={x} className={s.MD_CELL}>
                <Inline inline={cell} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Tool({ block }: { block: Extract<ScreenBlock, { kind: "tool" }> }) {
  const line = (
    <>
      <span className={s.toolDot(block.state)} />
      {block.name && <span className={s.CHAT_TOOL_NAME}>{block.name}</span>}
      <span className={s.CHAT_TOOL_TEXT}>{block.arg}</span>
    </>
  )
  if (block.result.length === 0 && block.diff.length === 0)
    return (
      <p className={s.CHAT_TOOL} data-tp-part="tool" data-state={block.state}>
        {line}
      </p>
    )
  return (
    <details className={s.CHAT_TOOL_FOLD} open data-tp-part="tool" data-state={block.state}>
      <summary className={s.CHAT_TOOL_OPEN}>{line}</summary>
      {block.result.length > 0 && <p className={s.LIVE_RESULT}>{block.result.join("\n")}</p>}
      {block.diff.length > 0 && (
        <pre className={s.LIVE_DIFF}>
          {block.diff.map((row, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the lines of one fixed diff
            <span key={i} className={s.liveDiffLine(row.kind)}>
              <span className={s.LIVE_DIFF_NO}>{row.no}</span>
              {row.kind === "add" ? "+" : row.kind === "del" ? "-" : " "} {row.text}
              {"\n"}
            </span>
          ))}
        </pre>
      )}
    </details>
  )
}

function Block({ block }: { block: ScreenBlock }) {
  if (block.kind === "note") return <p className={s.LIVE_NOTE}>{block.text}</p>
  if (block.kind === "tool") return <Tool block={block} />
  const role = block.kind === "user" ? "user" : "assistant"
  return (
    <article className={s.chatTurnClass({ flash: false, current: false, role })} data-tp-part="entry" data-role={role}>
      {block.kind === "user" && block.queued && <span className={s.LIVE_QUEUED}>{t("transcript.queued")}</span>}
      <div className={role === "user" ? s.chatBubble(block.kind === "user" && block.queued === true) : "min-w-0"}>
        <div className={s.MD}>
          {block.parts.map((part, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a message's parts keep their order as it grows
            <Part key={i} part={part} />
          ))}
        </div>
      </div>
    </article>
  )
}

/** A choice the engine is waiting on: what it is about, then one row per option, each answering or ticking it. */
function Menu({ menu, onAnswer }: { menu: ScreenMenu; onAnswer: (keys: string) => void }) {
  return (
    <section className={s.LIVE_MENU} data-tp-part="live-menu">
      {menu.title && <p className={s.LIVE_MENU_TITLE}>{menu.title}</p>}
      {menu.body.length > 0 && <p className={s.LIVE_MENU_BODY}>{menu.body.join("\n")}</p>}
      {menu.options.map((option, i) => (
        <Button
          // biome-ignore lint/suspicious/noArrayIndexKey: a menu's options keep their order
          key={i}
          variant="row"
          className={s.LIVE_MENU_OPTION}
          role={option.checked === undefined ? undefined : "checkbox"}
          aria-checked={option.checked}
          onClick={() => onAnswer(option.keys)}
        >
          <span className={s.LIVE_MENU_LABEL}>
            {option.checked !== undefined && <span className={s.liveCheck(option.checked)} />}
            {option.label}
          </span>
          {option.detail && <span className={s.LIVE_MENU_DETAIL}>{option.detail}</span>}
        </Button>
      ))}
    </section>
  )
}

export function ScreenBlocks({
  blocks,
  status,
  menu,
  onAnswer,
}: {
  blocks: readonly ScreenBlock[]
  status: ScreenChat["status"]
  menu: ScreenMenu | null
  onAnswer: (keys: string) => void
}) {
  return (
    <div data-tp-part="live">
      {blocks.map((block, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the screen's blocks keep their order as they grow
        <Block key={i} block={block} />
      ))}
      {menu && <Menu menu={menu} onAnswer={onAnswer} />}
      {status?.working && (
        <p className={s.LIVE_STATUS} data-tp-part="live-status">
          <span className={s.toolDot("running")} />
          <span className={s.LIVE_STATUS_TEXT}>{status.text}</span>
        </p>
      )}
    </div>
  )
}
