import type { ScreenBlock, ScreenMenu, ScreenPart } from "@sma1lboy/rove-core/types/screen-chat.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Tabs } from "@sma1lboy/rove-ui/tabs.tsx"
import { Fragment, type ReactNode, useContext, useEffect, useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import { askLabel } from "../ui/chat/ask-label.ts"
import { ChatFoldRow, ChatRow, RowText } from "../ui/chat/transcript-row.tsx"
import * as s from "../ui/chat/transcript.ts"
import { OwnAnswer, ownAnswerAt, ownAnswerKeys } from "./live/own-answer.tsx"
import { useSteadyCard } from "./live/steady-card.ts"
import { type StepBrief, counted, countedBrief, screenBrief, withoutName } from "./live/step-brief.ts"
import type { StepWords } from "./live/step-words.ts"
import { MarkdownView } from "./markdown-view.tsx"
import { InlineCode } from "./markdown/md-link.tsx"
import { TaskTitles, useToolName } from "./notice-label.ts"
import { type LiveInline, type NoteDetail, blockNotice, splitWords, useTyped } from "./screen-chat.ts"
import type { ToolLine } from "./transcript-data.ts"
import { NoticeRow } from "./transcript-parts.tsx"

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

function Inline({ inline, writing }: { inline: readonly LiveInline[]; writing: boolean }) {
  let offset = 0
  const runs: LiveInline[][] = []
  for (const piece of inline) {
    const last = runs.at(-1)
    if (piece.code && last?.[0]?.code) last.push(piece)
    else runs.push([piece])
  }
  return (
    <>
      {runs.map((run, i) => {
        const drawn = run.map((piece) => {
          const at = offset
          offset += piece.text.length
          return { at, key: `${at}${piece.fresh ? "f" : ""}`, words: words(piece, at) }
        })
        const [first] = drawn
        if (run[0]?.code)
          return (
            <InlineCode
              key={first?.at}
              text={run.map((piece) => piece.text).join("")}
              writing={i === runs.length - 1 && (writing || run.at(-1)?.fresh === true)}
            >
              {drawn.map((piece) => (
                <Fragment key={piece.key}>{piece.words}</Fragment>
              ))}
            </InlineCode>
          )
        return run[0]?.bold ? (
          <strong key={first?.key}>{first?.words}</strong>
        ) : (
          <Fragment key={first?.key}>{first?.words}</Fragment>
        )
      })}
    </>
  )
}

function Part({ part, writing }: { part: ScreenPart; writing: boolean }) {
  if (part.kind === "quote")
    return (
      <blockquote className={s.MD_QUOTE}>
        <Inline inline={part.inline} writing={writing} />
      </blockquote>
    )
  if (part.kind === "para" && part.inline.length === 1 && part.inline[0]?.bold)
    return <p className={s.MD_H}>{part.inline[0].text}</p>
  if (part.kind === "para")
    return (
      <p className={s.MD_P}>
        <Inline inline={part.inline} writing={writing} />
      </p>
    )
  if (part.kind === "item")
    return (
      <p className={s.LIVE_ITEM} style={{ paddingLeft: `${part.depth * 16}px` }}>
        <span className={s.LIVE_ITEM_MARK}>{part.marker === "-" ? "•" : part.marker}</span>
        <span className="min-w-0">
          <Inline inline={part.inline} writing={writing} />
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
              <Inline inline={cell} writing={writing} />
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
                <Inline inline={cell} writing={writing} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const STOPPED = /^(?:interrupted|user rejected)\b/i

function Tool({
  block,
  saved,
  steps,
  detail,
  asks,
  calm,
  words,
}: {
  block: Extract<ScreenBlock, { kind: "tool" }>
  saved?: ToolLine
  steps?: readonly ToolLine[]
  detail?: ReactNode
  asks: boolean
  calm?: boolean
  words?: StepBrief | undefined
}) {
  const titleOf = useContext(TaskTitles)
  const count = block.name ? null : counted(block.arg)
  const brief =
    words ?? (count && steps?.length ? countedBrief(count, steps, titleOf) : screenBrief(block, titleOf, saved))
  const shownName = useToolName(brief.name)
  const stopped = block.result.some((said) => STOPPED.test(said))
  const failed = count?.failed || Number(block.state === "failed" && !stopped)
  const several = count !== null && count.steps > 1
  const loud = failed > 0 && !(calm && several)
  const running = block.state === "running"
  const waits = running && block.result.some((said) => (asks ? /^waiting\b/i : /^waiting for perm/i).test(said))
  const command = !block.name || block.arg === brief.summary ? "" : block.arg
  const full = [brief.said, brief.said ? block.arg : command].filter(Boolean).join("\n")
  const line = (
    <>
      {shownName && <span className={s.CHAT_TOOL_NAME}>{shownName}</span>}
      <RowText
        text={brief.file ? brief.summary : withoutName(brief.name, brief.summary)}
        file={brief.file}
        className={running && !waits ? s.CHAT_TOOL_TEXT_RUNNING : s.CHAT_TOOL_TEXT}
      />
      {failed > 0 && (
        <span className={loud ? s.CHAT_TOOL_FAILED : "flex-none"}>
          {t(several ? "transcript.toolsFailed" : "transcript.failed", { count: failed })}
        </span>
      )}
      {waits && <span className={s.CHAT_ROW_WHEN}>{t("transcript.awaitingApproval")}</span>}
    </>
  )
  if (!full && !detail && block.result.length === 0 && block.diff.length === 0)
    return (
      <ChatRow
        lead={loud ? "failed" : failed > 0 ? "ok" : block.state}
        className={s.CHAT_ROW_STEP}
        data-tp-part="tool"
        data-state={block.state}
      >
        {line}
      </ChatRow>
    )
  return (
    <ChatFoldRow
      lead={running && !waits ? "running" : "fold"}
      open={block.state === "failed" || block.result.some((said) => /^error\b/i.test(said))}
      className={s.CHAT_ROW_STEP}
      summary={line}
      data-tp-part="tool"
      data-state={block.state}
    >
      {detail}
      {full && <pre className={s.CHAT_TOOL_FULL}>{full}</pre>}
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
    </ChatFoldRow>
  )
}

function Block({
  block,
  detail,
  writing,
  ...tool
}: {
  block: ScreenBlock
  detail?: ReactNode
  writing: boolean
  saved?: ToolLine
  steps?: readonly ToolLine[]
  asks: boolean
  calm?: boolean
  words?: StepBrief | undefined
}) {
  const count = block.kind === "note" && counted(block.text)
  if (block.kind === "note" && count) {
    const state = count.running ? "running" : "ok"
    const line = { kind: "tool", name: "", arg: block.text, state, result: [], diff: [] } as const
    return <Tool block={line} detail={detail} {...tool} />
  }
  if (block.kind === "note" && detail)
    return (
      <ChatFoldRow
        fit
        className={s.CHAT_ROW_STEP}
        data-tp-part="live-note"
        summary={<span className={s.CHAT_ROW_CUT}>{block.text}</span>}
      >
        {detail}
      </ChatFoldRow>
    )
  if (block.kind === "note")
    return (
      <ChatRow lead="ok" className={s.CHAT_ROW_STEP} data-tp-part="live-note">
        <span className={s.CHAT_ROW_CUT}>{block.text}</span>
      </ChatRow>
    )
  if (block.kind === "tool") return <Tool block={block} detail={detail} {...tool} />
  const notice = blockNotice(block)
  if (notice)
    return (
      <NoticeRow
        entry={{ index: -1, role: "system", at: "", text: notice.summary, tools: [], notice }}
        flash={false}
        when=""
      />
    )
  const role = block.kind === "user" ? "user" : "assistant"
  return (
    <article className={s.chatTurnClass({ flash: false, role })} data-tp-part="entry" data-role={role}>
      <div className={role === "user" ? s.chatBubble(block.kind === "user" && block.queued === true) : "min-w-0"}>
        <div className={s.MD}>
          {block.parts.map((part, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a message's parts keep their order as it grows
            <Part key={i} part={part} writing={writing && i === block.parts.length - 1} />
          ))}
        </div>
      </div>
    </article>
  )
}

function Menu({ menu, onAnswer, skip }: { menu: ScreenMenu; onAnswer: (keys: string) => unknown; skip?: string }) {
  const id = menu.id ?? [menu.title, ...menu.body, ...menu.options.map((option) => option.label)].join("\n")
  const [picked, setPicked] = useState<string | null>(null)
  const release = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // biome-ignore lint/correctness/useExhaustiveDependencies: a different question clears the picked option
  useEffect(() => {
    clearTimeout(release.current)
    setPicked(null)
  }, [id])
  useEffect(() => () => clearTimeout(release.current), [])
  const [writing, setWriting] = useState<string | null>(null)
  const [said, setSaid] = useState<Readonly<Record<string, string>>>({})
  const own = ownAnswerAt(menu)
  const card = useSteadyCard(menu.tabs?.map((tab) => tab.label).join("\n"), id)
  const press = (keys: string) => void Promise.resolve(onAnswer(keys)).catch(() => {})
  const single = (keys: string) => {
    if (picked !== null) return
    setPicked(keys)
    clearTimeout(release.current)
    Promise.resolve(onAnswer(keys)).then(
      () => {
        release.current = setTimeout(() => setPicked((now) => (now === keys ? null : now)), 2000)
      },
      () => {
        clearTimeout(release.current)
        setPicked(null)
      },
    )
  }
  return (
    <section ref={card} className={s.LIVE_MENU} data-tp-part="live-menu" data-keep-clear="">
      {menu.tabs && (
        <Tabs
          boxed
          className={s.LIVE_MENU_TABS}
          tabs={menu.tabs.map((tab, i) => ({ id: String(i), label: tab.done ? `✓ ${tab.label}` : tab.label }))}
          value={String(menu.tabs.findIndex((tab) => tab.current))}
          onChange={(id) => press(menu.tabs?.[Number(id)]?.keys ?? "")}
        />
      )}
      <div className={s.LIVE_MENU_HEAD}>
        {menu.title && (
          <div className={s.LIVE_MENU_TITLE}>
            {menu.question && menu.title.includes("](") ? <MarkdownView source={menu.title} /> : menu.title}
          </div>
        )}
        {skip !== undefined && (
          <Button
            variant="icon"
            className={s.LIVE_MENU_SKIP}
            title={t("transcript.skipQuestion")}
            aria-label={t("transcript.skipQuestion")}
            data-tp-part="live-menu-skip"
            aria-disabled={picked !== null || undefined}
            onClick={() => single(skip)}
          >
            <Mark is="x" />
          </Button>
        )}
      </div>
      {menu.body.length > 0 && (
        <p className={s.LIVE_MENU_BODY}>{menu.body.map((line) => askLabel(line).text).join("\n")}</p>
      )}
      {menu.options.map((option, i) => {
        const label = option.label === "Type something else" && i === own ? t("transcript.ownWords") : option.label
        if (i === own && writing === menu.title) {
          const words = said[menu.title] ?? ""
          const keys = ownAnswerKeys(option.keys, words)
          return (
            <OwnAnswer
              key="own"
              label={label}
              value={words}
              busy={picked !== null}
              onChange={(next) => setSaid((all) => ({ ...all, [menu.title]: next }))}
              onSend={() => single(keys)}
              onClose={() => setWriting(null)}
            />
          )
        }
        const { text, best } = askLabel(label)
        const one = option.checked === undefined
        const chosen = one && picked === option.keys
        return (
          <Button
            // biome-ignore lint/suspicious/noArrayIndexKey: a menu's options keep their order
            key={i}
            data-menu-option=""
            variant="row"
            className={chosen ? `${s.LIVE_MENU_OPTION} bg-primary-soft` : s.LIVE_MENU_OPTION}
            role={one ? undefined : "checkbox"}
            aria-checked={option.checked}
            aria-label={label}
            aria-description={option.detail}
            aria-disabled={one && picked !== null && !chosen ? true : undefined}
            aria-busy={chosen || undefined}
            onClick={() => {
              if (i === own) return setWriting(menu.title)
              return one ? single(option.keys) : press(option.keys)
            }}
          >
            <span className={s.LIVE_MENU_BADGE} aria-hidden="true">
              {String.fromCharCode(65 + i)}
            </span>
            <span className={s.LIVE_MENU_TEXT}>
              <span className={s.LIVE_MENU_LABEL}>
                {option.checked !== undefined && <span className={s.liveCheck(option.checked)} />}
                {best && <Mark is="star" className="flex-none text-primary" />}
                <span className={best ? "font-semibold" : undefined}>{text}</span>
              </span>
              {option.detail && <span className={s.LIVE_MENU_DETAIL}>{option.detail}</span>}
            </span>
            {option.checked === undefined && (
              <span className={s.LIVE_MENU_GO}>
                <Chevron right />
              </span>
            )}
          </Button>
        )
      })}
    </section>
  )
}

export function ScreenBlocks({
  blocks,
  details,
  menu,
  onAnswer,
  skip,
  working = false,
  running,
  steps,
  words,
  askedSaved = false,
}: {
  blocks: readonly ScreenBlock[]
  details: ReadonlyMap<number, ReactNode>
  menu: ScreenMenu | null
  onAnswer: (keys: string) => unknown
  skip?: string
  working?: boolean
  running?: ToolLine
  steps?: ReadonlyMap<number, NoteDetail>
  words?: StepWords
  askedSaved?: boolean
}) {
  const typed = useTyped(blocks)
  return (
    <div className={s.CHAT_LIVE} data-tp-part="live">
      {typed.map((block, i) =>
        words?.get(i) === null || (askedSaved && i === 0) ? null : (
          <Block
            // biome-ignore lint/suspicious/noArrayIndexKey: the screen's blocks keep their order as they grow
            key={i}
            block={block}
            detail={details.get(i)}
            writing={working && i === typed.length - 1}
            saved={i === typed.length - 1 ? running : undefined}
            steps={steps?.get(i)?.tools}
            words={words?.get(i) ?? undefined}
            asks={menu !== null && i === typed.length - 1}
            calm={menu !== null}
          />
        ),
      )}
      {menu && <Menu menu={menu} onAnswer={onAnswer} skip={skip} />}
    </div>
  )
}
