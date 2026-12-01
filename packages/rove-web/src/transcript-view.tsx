/**
 * The side panel's Chat tab: the engine's own conversation (`output.read` history + live `transcript.update`
 * pushes) as readable messages, newest at the bottom. Read only: typing goes to the terminal. A message's tool calls
 * fold behind a count; Copy takes one message.
 */

import { type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { useBlobUrl } from "./artifact-view.tsx"
import { blobType } from "./artifact.ts"
import { t, useLocale } from "./i18n/index.ts"
import { MarkdownView, markText } from "./markdown-view.tsx"
import type { AppModel } from "./model.ts"
import { ScreenBlocks } from "./screen-chat-view.tsx"
import { liveTail, useEngineTab, useScreenChat } from "./screen-chat.ts"
import { useStore } from "./store.ts"
import { streamKey } from "./term-contract.ts"
import {
  type Entry,
  entryCopyText,
  exportMarkdown,
  findEntries,
  foldToolRuns,
  hitIsOlder,
  locateHit,
  splitImageRefs,
  toolsMatch,
} from "./transcript-data.ts"
import { transcriptTarget } from "./transcript-focus.ts"
import { useTranscript } from "./transcript-load.ts"
import { Thinking, ToolRow, type TranscriptShow } from "./transcript-parts.tsx"
import { closeDialog, dialog, toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { INPUT } from "./ui/text.ts"
import * as s from "./ui/transcript.ts"

/** Polling cadence when the bridge does not support push streaming. */
const LIVE_MS = 3000
/** Safety fallback poll while push streaming (`transcript.subscribe`) is active. */
const FALLBACK_POLL_MS = 15_000
/** Scrolled this close to the top, the next older page loads; this close to the bottom, new messages keep it pinned. */
const EDGE_PX = 80
const FLASH_MS = 2500
const NO_TEXT: ReadonlyMap<string, string> = new Map()

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }))
  const link = document.createElement("a")
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}

const timeOf = (at: string): string => {
  const when = new Date(at)
  return Number.isNaN(when.getTime()) ? "" : when.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
}

/** The full picture over the page: Esc or a click outside it closes. */
function ImageDialog({ url, name }: { url: string; name: string }) {
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.preventDefault()
      closeDialog()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])
  return (
    <div className={s.CHAT_IMAGE_OVERLAY} onMouseDown={(e) => e.target === e.currentTarget && closeDialog()}>
      <dialog open aria-label={name} className={s.CHAT_IMAGE_DIALOG}>
        <img src={url} alt={name} className={s.CHAT_IMAGE_FULL} />
      </dialog>
    </div>
  )
}

/** One attached image: a small preview that opens the full picture; its path when the bridge cannot read it. */
function ImageRef({ model, path }: { model: AppModel; path: string }) {
  const [base64, setBase64] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    model.client.request<{ base64: string }>("attachment.get", { path }).then(
      (file) => live && setBase64(file.base64),
      () => live && setFailed(true),
    )
    return () => {
      live = false
    }
  }, [model, path])
  const url = useBlobUrl(base64, blobType("image", path))
  const name = path.split("/").pop() ?? path
  if (failed) return <span className={s.CHAT_TOOL}>{path}</span>
  if (!url) return <span className={s.CHAT_IMAGE} />
  return (
    <Button
      variant="row"
      className={s.CHAT_IMAGE_OPEN}
      title={name}
      onClick={() => dialog.set(<ImageDialog url={url} name={name} />)}
    >
      <img src={url} alt={name} className={s.CHAT_IMAGE} />
    </Button>
  )
}

function EntryView(props: {
  model: AppModel
  entry: Entry
  failed: ReadonlySet<string>
  outputs: ReadonlyMap<string, string>
  ended: ReadonlyMap<string, string>
  thinking?: string
  show: TranscriptShow
  needle: string
  flash: boolean
  current: boolean
  onCopy: () => void
}) {
  const { entry } = props
  const began = Date.parse(entry.at)
  const lines = entry.tools.map((tool, i) => {
    const ended = Date.parse(props.ended.get(tool.callId) ?? "")
    return (
      <ToolRow
        // biome-ignore lint/suspicious/noArrayIndexKey: a message's calls have no ids of their own; their order is fixed
        key={i}
        tool={tool}
        failed={props.failed.has(tool.callId)}
        needle={props.needle}
        output={props.outputs.get(tool.callId)}
        ran={ended >= began ? ended - began : undefined}
        show={props.show}
      />
    )
  })
  const said = useMemo(() => splitImageRefs(entry.text), [entry.text])
  const images = [...new Set([...said.images, ...(entry.images ?? [])])]
  const bad = entry.tools.filter((tool) => props.failed.has(tool.callId)).length
  if (entry.notice) {
    const { kind, status, summary, details } = entry.notice
    return (
      <details className={s.chatNoticeClass(props)} data-index={entry.index} data-tp-part="notice" data-status={status}>
        <summary className={s.CHAT_NOTICE_HEAD}>
          <span className={s.CHAT_NOTICE_KIND}>{kind}</span>
          {status && <span className={s.chatNoticeStatus(status)}>{status}</span>}
          <span className={s.CHAT_NOTICE_TEXT}>{markText(summary, props.needle)}</span>
          <span className={s.CHAT_WHEN}>{timeOf(entry.at)}</span>
        </summary>
        <pre className={s.CHAT_TOOL_FULL}>{details}</pre>
      </details>
    )
  }
  return (
    <article
      className={s.chatTurnClass({ ...props, role: entry.role })}
      data-index={entry.index}
      data-tp-part="entry"
      data-role={entry.role}
    >
      {props.thinking && <Thinking text={props.thinking} />}
      {entry.role === "system" && (
        <span className={s.chatWho(entry.role)} data-tp-part="entry-who">
          {t("transcript.system")}
        </span>
      )}
      {(said.text !== "" || images.length > 0) && (
        <div className={entry.role === "user" ? s.CHAT_BUBBLE : "min-w-0"}>
          {said.text !== "" && (
            <div data-tp-part="entry-text">
              <MarkdownView source={said.text} needle={props.needle} />
            </div>
          )}
          {images.length > 0 && (
            <div className={s.CHAT_IMAGES}>
              {images.map((path) => (
                <ImageRef key={path} model={props.model} path={path} />
              ))}
            </div>
          )}
        </div>
      )}
      {entry.tools.length > 1 ? (
        <details
          className={s.CHAT_FOLD}
          open={props.show.open || toolsMatch(entry, props.needle)}
          data-tp-part="tools-fold"
        >
          <summary className={s.CHAT_FOLD_SUMMARY} data-tp-part="tools-summary">
            <span className={s.CHAT_FOLD_CHEVRON}>›</span>
            {t("transcript.tools", { count: entry.tools.length })}
            {bad > 0 && <span className={s.CHAT_TOOL_FAILED}>{t("transcript.toolsFailed", { count: bad })}</span>}
          </summary>
          {lines}
        </details>
      ) : (
        lines
      )}
      {said.text !== "" && (
        <footer className={s.CHAT_FOOT} data-tp-part="entry-head">
          <Button
            variant="icon"
            aria-label={t("transcript.copy")}
            title={`${t("transcript.copy")} · ${timeOf(entry.at)}`}
            data-tp-part="entry-copy"
            onClick={props.onCopy}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
              <path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2" />
            </svg>
          </Button>
        </footer>
      )}
    </article>
  )
}

const PLAIN: TranscriptShow = {}

export function TranscriptView({
  model,
  task,
  active,
  show = PLAIN,
  bar = false,
}: {
  model: AppModel
  task: TaskRow
  active: boolean
  /** What a theme package's transcript adds to each entry; the Chat tab adds nothing. */
  show?: TranscriptShow
  /** The find box and Export above the thread; a theme package asks for them, the Chat tab has neither. */
  bar?: boolean
}) {
  useLocale()
  const loader = useTranscript(model, task.id, active)
  const { state, streaming } = loader
  const [query, setQuery] = useState("")
  const [step, setStep] = useState(0)
  const [flash, setFlash] = useState<number | null>(null)
  const thread = useRef<HTMLDivElement>(null)
  // Pinned to the bottom until the reader scrolls up; what keeps the newest message in view as it arrives.
  const pinned = useRef(true)
  // The thread's height and offset before an older page lands, so the reader keeps their place.
  const anchor = useRef<{ height: number; top: number } | null>(null)
  const target = useStore(transcriptTarget)

  const ready = state.kind === "ready" ? state : null
  const entries = useMemo(() => foldToolRuns(ready?.transcript.entries ?? []), [ready?.transcript])
  const failed = ready?.transcript.failed ?? new Set<string>()
  const outputs = ready?.transcript.outputs ?? NO_TEXT
  const ended = ready?.transcript.ended ?? NO_TEXT
  // Reasoning sits above the message it led to: the first one drawn at or after it.
  const thinking = useMemo(() => {
    const by = new Map<number, string>()
    if (!show.thinking || !ready) return by
    for (const [index, thought] of ready.transcript.thoughts) {
      const at = (entries.find((entry) => entry.index >= index) ?? entries.at(-1))?.index
      if (at !== undefined) by.set(at, by.has(at) ? `${by.get(at)}\n${thought.text}` : thought.text)
    }
    return by
  }, [show.thinking, ready, entries])
  const matches = useMemo(() => findEntries(entries, query), [entries, query])
  const at = matches.length === 0 ? 0 : Math.min(step, matches.length - 1)
  const currentIndex = matches[at] ?? null

  // While a turn runs, the engine's screen is the newest end of the thread: history up to the first message on screen, then the screen.
  const kind = task.rowStatus?.kind
  const live = kind === "running" || kind === "needs-input"
  const engineTab = useEngineTab(model, task.id)
  const screen = useScreenChat(model, task.id, engineTab, task.engine?.protocol, active && live && ready !== null)
  const tail = useMemo(() => (screen ? liveTail(entries, screen.blocks) : null), [screen, entries])
  const from = tail?.from ?? null
  const settled = from === null ? entries : entries.filter((entry) => entry.index < from)

  const scrollTo = (index: number) => {
    pinned.current = false
    thread.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: "center" })
  }

  // Live: while the engine works, read what it wrote since; the moment it stops, once more.
  const { refresh } = loader
  // biome-ignore lint/correctness/useExhaustiveDependencies: a status change is the cue to read again
  useEffect(() => {
    if (active) void refresh()
  }, [active, kind, refresh])
  useEffect(() => {
    if (!active || !live) return
    const timer = setInterval(() => void refresh(), streaming ? FALLBACK_POLL_MS : LIVE_MS)
    return () => clearInterval(timer)
  }, [active, live, refresh, streaming])

  // New messages keep a pinned reader at the bottom; an older page keeps the reader's place.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the loaded messages change
  useLayoutEffect(() => {
    const el = thread.current
    if (!el) return
    if (anchor.current) {
      el.scrollTop = anchor.current.top + (el.scrollHeight - anchor.current.height)
      anchor.current = null
    } else if (pinned.current) el.scrollTop = el.scrollHeight
  }, [entries, screen])

  const older = async () => {
    const el = thread.current
    if (el) anchor.current = { height: el.scrollHeight, top: el.scrollTop }
    await loader.loadOlder()
  }

  // A palette hit: find its message, paging back through older ones until it turns up.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `older` and `scrollTo` are fresh closures each render; the request and what has loaded are the cues
  useEffect(() => {
    if (!target || target.taskId !== task.id || !ready || !active) return
    const index = locateHit(entries, target.hit)
    if (index !== null) {
      setFlash(index)
      scrollTo(index)
      transcriptTarget.set(null)
    } else if (ready.older && hitIsOlder(entries, target.hit)) {
      void older()
    } else transcriptTarget.set(null)
  }, [target, ready, entries, active, task.id])

  useEffect(() => {
    if (flash === null) return
    const timer = setTimeout(() => setFlash(null), FLASH_MS)
    return () => clearTimeout(timer)
  }, [flash])

  // Typing in the find box jumps to its first match.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new query moves the view
  useEffect(() => {
    setStep(0)
    const first = findEntries(entries, query)[0]
    if (first !== undefined) scrollTo(first)
  }, [query])

  const go = (delta: number) => {
    if (matches.length === 0) return
    const next = (at + delta + matches.length) % matches.length
    setStep(next)
    scrollTo(matches[next] as number)
  }

  const find = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault()
      go(e.shiftKey ? -1 : 1)
    } else if (e.key === "Escape" && query !== "") {
      e.stopPropagation()
      setQuery("")
    }
  }

  const copy = (entry: Entry) =>
    void navigator.clipboard.writeText(entryCopyText(entry, failed)).then(
      () => toast(t("transcript.copied")),
      () => toast(t("menu.copyFailed"), "error"),
    )

  const exportAll = async () => {
    const all = await loader.loadAll()
    if (!all) return
    const names = { user: t("transcript.you"), assistant: t("transcript.agent"), system: t("transcript.system") }
    const slug = task.label.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "conversation"
    download(`${slug}.md`, exportMarkdown(task.label, foldToolRuns(all.entries), all.failed, names))
  }

  if (state.kind === "loading")
    return (
      <div className={s.CHAT}>
        <p className={s.CHAT_NOTE}>{t("transcript.loading")}</p>
      </div>
    )
  if (state.kind === "error") {
    return (
      <div className={s.CHAT}>
        <p className={`${s.CHAT_NOTE} text-error`}>{t("transcript.error", { error: state.message })}</p>
        <p className={s.CHAT_NOTE}>
          <Button onClick={loader.reload}>{t("transcript.retry")}</Button>
        </p>
      </div>
    )
  }
  if (state.kind === "terminal") {
    return (
      <div className={s.CHAT}>
        <p className={s.CHAT_NOTE}>{t("transcript.noHistory")}</p>
        <pre className={`${s.CHAT_TAIL} min-h-0 flex-1 overflow-y-auto`}>{state.tail.join("\n")}</pre>
      </div>
    )
  }

  return (
    <div className={s.CHAT} data-tp-part="transcript" data-live={live || undefined}>
      {bar && (
        <div className={s.CHAT_BAR} data-tp-part="transcript-bar">
          <input
            className={`${INPUT} ${s.CHAT_FIND}`}
            value={query}
            placeholder={t("transcript.findPlaceholder")}
            aria-label={t("transcript.findPlaceholder")}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={find}
          />
          {query.trim() !== "" && (
            <>
              <span className={s.CHAT_COUNT}>
                {matches.length === 0
                  ? t("transcript.findNone")
                  : t("transcript.findCount", { at: at + 1, total: matches.length })}
              </span>
              <Button onClick={() => go(-1)} disabled={matches.length === 0}>
                {t("transcript.prev")}
              </Button>
              <Button onClick={() => go(1)} disabled={matches.length === 0}>
                {t("transcript.next")}
              </Button>
            </>
          )}
          <Button
            variant="icon"
            className={s.CHAT_EXPORT}
            aria-label={t("transcript.export")}
            title={t("transcript.export")}
            onClick={() => void exportAll()}
            disabled={entries.length === 0}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M8 2.5v8m0 0L5 7.5m3 3 3-3M3 13.5h10" />
            </svg>
          </Button>
        </div>
      )}
      <div
        ref={thread}
        className={s.CHAT_THREAD}
        data-tp-part="transcript-thread"
        onScroll={(e) => {
          const el = e.currentTarget
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < EDGE_PX
          if (el.scrollTop < EDGE_PX && ready?.older && !loader.paging) void older()
        }}
      >
        {ready?.older && (
          <p className={s.CHAT_NOTE}>
            <Button onClick={() => void older()} disabled={loader.paging}>
              {t("transcript.older")}
            </Button>
          </p>
        )}
        {entries.length === 0 && !tail?.blocks.length && <p className={s.CHAT_NOTE}>{t("transcript.empty")}</p>}
        {settled.map((entry) => (
          <EntryView
            key={entry.index}
            model={model}
            entry={entry}
            failed={failed}
            outputs={outputs}
            ended={ended}
            thinking={thinking.get(entry.index)}
            show={show}
            needle={query}
            flash={flash === entry.index}
            current={currentIndex === entry.index}
            onCopy={() => copy(entry)}
          />
        ))}
        {tail && (
          <ScreenBlocks
            blocks={tail.blocks}
            status={screen?.status ?? null}
            menu={screen?.menu ?? null}
            onAnswer={(keys) =>
              engineTab &&
              void model.client
                .request("term.input", { stream: streamKey(task.id, engineTab), data: keys })
                .catch((e) => toast(String(e), "error"))
            }
          />
        )}
      </div>
    </div>
  )
}
