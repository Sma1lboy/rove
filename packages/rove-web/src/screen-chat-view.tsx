import type { ScreenBlock, ScreenMenu, ScreenPart } from "@sma1lboy/rove-core/types/screen-chat.ts"
import { Fragment, type ReactNode } from "react"
import { type LiveInline, splitWords, useTyped } from "./screen-chat.ts"
import { Button } from "./ui/button.tsx"
import { Dots } from "./ui/dots.tsx"
import { Mark } from "./ui/glyph.tsx"
import * as s from "./ui/transcript.ts"

function words(piece: LiveInline, offset: number): ReactNode {
  if (!piece.fresh) return piece.text
  let at = offset
  return splitWords(piece.text).map((word) => {
    const key = at
    at += word.length
    return (
      <span key={key} className={s.LIVE_WORD}>
        {word}
      </span>
    )
  })
}

function Inline({ inline }: { inline: readonly LiveInline[] }) {
  let offset = 0
  return (
    <>
      {inline.map((piece) => {
        const at = offset
        offset += piece.text.length
        const key = `${at}${piece.fresh ? "f" : ""}`
        return piece.code ? (
          <code key={key} className={s.MD_CODE}>
            {words(piece, at)}
          </code>
        ) : piece.bold ? (
          <strong key={key}>{words(piece, at)}</strong>
        ) : (
          <Fragment key={key}>{words(piece, at)}</Fragment>
        )
      })}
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

function Block({ block, detail }: { block: ScreenBlock; detail?: ReactNode }) {
  if (block.kind === "note" && detail)
    return (
      <details className={s.LIVE_NOTE_FOLD} data-tp-part="live-note">
        <summary className={s.CHAT_FOLD_SUMMARY}>
          <Mark is="fold" className={s.CHAT_FOLD_CHEVRON} />
          {block.text}
        </summary>
        {detail}
      </details>
    )
  if (block.kind === "note") return <p className={s.LIVE_NOTE}>{block.text}</p>
  if (block.kind === "tool") return <Tool block={block} />
  const role = block.kind === "user" ? "user" : "assistant"
  return (
    <article className={s.chatTurnClass({ flash: false, role })} data-tp-part="entry" data-role={role}>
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
          <span className={s.LIVE_MENU_BADGE} aria-hidden="true">
            {String.fromCharCode(65 + i)}
          </span>
          <span className={s.LIVE_MENU_TEXT}>
            <span className={s.LIVE_MENU_LABEL}>
              {option.checked !== undefined && <span className={s.liveCheck(option.checked)} />}
              {option.label}
            </span>
            {option.detail && <span className={s.LIVE_MENU_DETAIL}>{option.detail}</span>}
          </span>
        </Button>
      ))}
    </section>
  )
}

export function ScreenBlocks({
  blocks,
  details,
  menu,
  onAnswer,
}: {
  blocks: readonly ScreenBlock[]
  details: ReadonlyMap<number, ReactNode>
  menu: ScreenMenu | null
  onAnswer: (keys: string) => void
}) {
  const typed = useTyped(blocks)
  return (
    <div data-tp-part="live">
      {typed.map((block, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the screen's blocks keep their order as they grow
        <Block key={i} block={block} detail={details.get(i)} />
      ))}
      {menu && <Menu menu={menu} onAnswer={onAnswer} />}
    </div>
  )
}

export function LiveStatus({ text }: { text: string }) {
  return (
    <p className={s.LIVE_STATUS} data-tp-part="live-status">
      <span className={`${s.toolDot("running")} ${s.LIVE_STATUS_DOT}`} />
      <span className={s.LIVE_STATUS_DOTS}>
        <Dots />
      </span>
      <span className={s.LIVE_STATUS_TEXT}>{text}</span>
    </p>
  )
}
