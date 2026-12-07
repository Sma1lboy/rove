import { IconCopy, IconQuote } from "@tabler/icons-react"
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { useBlobUrl } from "./artifact-view.tsx"
import { blobType } from "./artifact.ts"
import { BOT_WAKE } from "./bots.ts"
import { replyQuote } from "./chat-picker.ts"
import { t, useLocale } from "./i18n/index.ts"
import { MarkdownView } from "./markdown-view.tsx"
import type { AppModel } from "./model.ts"
import { useEngineTab } from "./screen-chat.ts"
import { useStore } from "./store.ts"
import { appendQuote, draftKey } from "./term-drafts.ts"
import { type Entry, entryCopyText, foldToolRuns, hitIsOlder, locateHit, splitImageRefs } from "./transcript-data.ts"
import { transcriptTarget } from "./transcript-focus.ts"
import { useLiveChat } from "./transcript-live.tsx"
import { useTranscript } from "./transcript-load.ts"
import { Thinking, ToolRow, type TranscriptShow } from "./transcript-parts.tsx"
import { closeDialog, dialog, toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { JumpToLatest } from "./ui/chat-composer.tsx"
import { Dots } from "./ui/dots.tsx"
import { Mark } from "./ui/glyph.tsx"
import * as s from "./ui/transcript.ts"
import { compactTokens } from "./usage-data.ts"

const LIVE_MS = 3000
const FALLBACK_POLL_MS = 15_000
const EDGE_PX = 80
const AWAY_PX = 400
const FLASH_MS = 2500
const NO_TEXT: ReadonlyMap<string, string> = new Map()
const NO_IMAGES: ReadonlyMap<string, readonly string[]> = new Map()

const timeOf = (at: string): string => {
  const when = new Date(at)
  return Number.isNaN(when.getTime()) ? "" : when.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
}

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

export function ImageRef({ model, path, large }: { model: AppModel; path: string; large?: boolean }) {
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
  return <ImageThumb url={url} name={name} large={large} />
}

function ImageThumb({ url, name, large }: { url: string; name: string; large?: boolean }) {
  return (
    <Button
      variant="row"
      className={s.CHAT_IMAGE_OPEN}
      title={name}
      onClick={() => dialog.set(<ImageDialog url={url} name={name} />)}
    >
      <img src={url} alt={name} className={large ? s.CHAT_IMAGE_LARGE : s.CHAT_IMAGE} />
    </Button>
  )
}

function EntryView(props: {
  model: AppModel
  entry: Entry
  failed: ReadonlySet<string>
  outputs: ReadonlyMap<string, string>
  toolImages: ReadonlyMap<string, readonly string[]>
  ended: ReadonlyMap<string, string>
  thinking?: string
  show: TranscriptShow
  flash: boolean
  onCopy: () => void
  onQuote?: () => void
}) {
  const { entry } = props
  const lines = entry.tools.map((tool, i) => {
    const began = Date.parse(tool.at ?? entry.at)
    const ended = Date.parse(props.ended.get(tool.callId) ?? "")
    return (
      <ToolRow
        // biome-ignore lint/suspicious/noArrayIndexKey: a message's calls have no ids of their own; their order is fixed
        key={i}
        tool={tool}
        failed={props.failed.has(tool.callId)}
        output={props.outputs.get(tool.callId)}
        ran={ended >= began ? ended - began : undefined}
        show={props.show}
      />
    )
  })
  const said = useMemo(() => splitImageRefs(entry.text), [entry.text])
  const images = [...new Set([...said.images, ...(entry.images ?? [])])]
  const shots = [...new Set(entry.tools.flatMap((tool) => props.toolImages.get(tool.callId) ?? []))]
  const bad = entry.tools.filter((tool) => props.failed.has(tool.callId)).length
  if (entry.compaction) {
    const before = entry.compaction.tokensBefore
    return (
      <div className={s.chatCompactionClass(props)} data-index={entry.index} data-tp-part="compaction">
        <span className={s.CHAT_COMPACTION_TEXT}>
          {before === undefined
            ? t("transcript.compacted")
            : t("transcript.compactedFrom", { tokens: compactTokens(before) })}
        </span>
        <span className={s.CHAT_COMPACTION_WHEN}>· {timeOf(entry.at)}</span>
      </div>
    )
  }
  if (entry.notice) {
    const { kind, status, summary, details } = entry.notice
    return (
      <details className={s.chatNoticeClass(props)} data-index={entry.index} data-tp-part="notice" data-status={status}>
        <summary className={s.CHAT_NOTICE_HEAD}>
          <span className={s.CHAT_NOTICE_KIND}>{kind}</span>
          {status && <span className={s.chatNoticeStatus(status)}>{status}</span>}
          <span className={s.CHAT_NOTICE_TEXT}>{summary}</span>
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
              <MarkdownView source={said.text} />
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
        <details className={s.CHAT_FOLD} open={props.show.open} data-tp-part="tools-fold">
          <summary className={s.CHAT_FOLD_SUMMARY} data-tp-part="tools-summary">
            <Mark is="fold" className={s.CHAT_FOLD_CHEVRON} />
            {t("transcript.tools", { count: entry.tools.length })}
            {bad > 0 && <span className={s.CHAT_TOOL_FAILED}>{t("transcript.toolsFailed", { count: bad })}</span>}
          </summary>
          {lines}
        </details>
      ) : (
        lines
      )}
      {shots.length > 0 && (
        <div className={s.CHAT_IMAGES} data-tp-part="tool-images">
          {shots.map((path) => (
            <ImageRef key={path} model={props.model} path={path} />
          ))}
        </div>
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
            <IconCopy aria-hidden="true" />
          </Button>
          {props.onQuote && (
            <Button
              variant="icon"
              aria-label={t("chatbar.quote")}
              title={t("chatbar.quote")}
              data-tp-part="entry-quote"
              onClick={props.onQuote}
            >
              <IconQuote aria-hidden="true" />
            </Button>
          )}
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
  footer,
}: {
  model: AppModel
  task: TaskRow
  active: boolean
  show?: TranscriptShow
  footer?: ReactNode
}) {
  const locale = useLocale()
  const loader = useTranscript(model, task.id, active)
  const loadedHere = useRef(loader.state.kind === "loading")
  if (loader.state.kind === "loading") loadedHere.current = true
  const arrived = loadedHere.current && loader.state.kind !== "loading"
  const { state, streaming } = loader
  const [flash, setFlash] = useState<number | null>(null)
  const thread = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const [away, setAway] = useState(false)
  const engineTab = useEngineTab(model, task.id)
  const draft = engineTab ? draftKey(task.id, engineTab) : null
  const anchor = useRef<{ height: number; top: number } | null>(null)
  const target = useStore(transcriptTarget)

  const ready = state.kind === "ready" ? state : null
  const entries = useMemo(
    () =>
      foldToolRuns((ready?.transcript.entries ?? []).filter((e) => e.role !== "user" || !e.text.startsWith(BOT_WAKE))),
    [ready?.transcript],
  )
  const failed = ready?.transcript.failed ?? new Set<string>()
  const outputs = ready?.transcript.outputs ?? NO_TEXT
  const toolImages = ready?.transcript.toolImages ?? NO_IMAGES
  const ended = ready?.transcript.ended ?? NO_TEXT
  const thinking = useMemo(() => {
    const by = new Map<number, string>()
    if (!show.thinking || !ready) return by
    for (const [index, thought] of ready.transcript.thoughts) {
      const at = (entries.find((entry) => entry.index >= index) ?? entries.at(-1))?.index
      if (at !== undefined) by.set(at, by.has(at) ? `${by.get(at)}\n${thought.text}` : thought.text)
    }
    return by
  }, [show.thinking, ready, entries])

  const kind = task.rowStatus?.kind
  const {
    live,
    from,
    thread: liveThread,
    status: liveStatus,
    screen,
  } = useLiveChat({
    model,
    task,
    active,
    entries,
    transcript: ready?.transcript ?? null,
  })
  const settled = useMemo(
    () => (from === null ? entries : entries.filter((entry) => entry.index < from)),
    [entries, from],
  )

  const scrollTo = (index: number) => {
    pinned.current = false
    thread.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: "center" })
  }

  const { refresh } = loader
  // biome-ignore lint/correctness/useExhaustiveDependencies: a status change is the cue to read again
  useEffect(() => {
    if (active) void refresh()
  }, [active, kind, live, refresh])
  useEffect(() => {
    if (!active || !live) return
    const timer = setInterval(() => void refresh(), streaming ? FALLBACK_POLL_MS : LIVE_MS)
    return () => clearInterval(timer)
  }, [active, live, refresh, streaming])

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the loaded messages change
  useLayoutEffect(() => {
    const el = thread.current
    if (!el) return
    if (anchor.current) {
      el.scrollTop = anchor.current.top + (el.scrollHeight - anchor.current.height)
      anchor.current = null
    } else if (pinned.current) el.scrollTop = el.scrollHeight
  }, [entries, screen])

  const float = useRef<HTMLDivElement>(null)
  const shown = state.kind === "ready"
  useLayoutEffect(() => {
    const over = float.current
    const list = thread.current
    if (!shown || !over || !list) return
    const fit = () => {
      list.style.paddingBottom = `${over.offsetHeight}px`
      if (pinned.current) list.scrollTop = list.scrollHeight
    }
    const watch = new ResizeObserver(fit)
    watch.observe(over)
    fit()
    return () => watch.disconnect()
  }, [shown])

  const older = async () => {
    const el = thread.current
    if (el) anchor.current = { height: el.scrollHeight, top: el.scrollTop }
    await loader.loadOlder()
  }
  const canOlder = !!ready?.older && !loader.paging
  const touchY = useRef(0)

  // biome-ignore lint/correctness/useExhaustiveDependencies: `older` is a fresh closure each render
  useEffect(() => {
    const el = thread.current
    if (!active || !canOlder || !el || el.clientHeight === 0) return
    if (el.scrollHeight < el.clientHeight * 2) void older()
  }, [active, canOlder, entries])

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

  // biome-ignore lint/correctness/useExhaustiveDependencies: EntryView reads the locale through t()
  const historyOutlivesScreenRepaints = useMemo(() => {
    const quote = (entry: Entry) => {
      const lines = replyQuote(entryCopyText(entry, failed))
      if (!lines || !draft) return
      appendQuote(draft, lines)
      const field = document.querySelector<HTMLTextAreaElement>(`[data-composer="${CSS.escape(draft)}"] textarea`)
      requestAnimationFrame(() => {
        field?.focus()
        field?.setSelectionRange(field.value.length, field.value.length)
      })
    }
    const copy = (entry: Entry) =>
      void navigator.clipboard.writeText(entryCopyText(entry, failed)).then(
        () => toast(t("transcript.copied")),
        () => toast(t("menu.copyFailed"), "error"),
      )
    return settled.map((entry) => (
      <EntryView
        key={entry.index}
        model={model}
        entry={entry}
        failed={failed}
        outputs={outputs}
        toolImages={toolImages}
        ended={ended}
        thinking={thinking.get(entry.index)}
        show={show}
        flash={flash === entry.index}
        onCopy={() => copy(entry)}
        onQuote={draft ? () => quote(entry) : undefined}
      />
    ))
  }, [settled, model, failed, outputs, toolImages, ended, thinking, show, flash, locale, draft])

  if (state.kind === "loading")
    return (
      <div className={s.CHAT} aria-busy="true">
        <output className={s.CHAT_LOADING}>
          <Dots />
          <span className="sr-only">{t("transcript.loading")}</span>
        </output>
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

  const latest = away && (
    <JumpToLatest
      label={t("chatbar.latest")}
      onClick={() => {
        const el = thread.current
        if (!el) return
        pinned.current = true
        el.scrollTop = el.scrollHeight
      }}
    />
  )
  return (
    <div className={s.CHAT} data-tp-part="transcript" data-live={live || undefined}>
      <div
        ref={thread}
        className={`${footer ? s.CHAT_THREAD_WIDE : s.CHAT_THREAD} ${arrived ? s.CHAT_ARRIVED : ""}`}
        data-tp-part="transcript-thread"
        onScroll={(e) => {
          const el = e.currentTarget
          const below = el.scrollHeight - el.scrollTop - el.clientHeight
          pinned.current = below < EDGE_PX
          setAway(below > AWAY_PX)
          if (el.scrollTop < EDGE_PX && canOlder) void older()
        }}
        onWheel={(e) => {
          if (e.deltaY < 0 && e.currentTarget.scrollTop === 0 && canOlder) void older()
        }}
        onTouchStart={(e) => {
          touchY.current = e.touches[0]?.clientY ?? 0
        }}
        onTouchMove={(e) => {
          const pull = (e.touches[0]?.clientY ?? 0) - touchY.current
          if (pull > 24 && e.currentTarget.scrollTop === 0 && canOlder) void older()
        }}
      >
        {ready?.older && (
          <p className={s.CHAT_NOTE}>
            <Button onClick={() => void older()} disabled={loader.paging}>
              {t("transcript.older")}
            </Button>
          </p>
        )}
        {entries.length === 0 && !screen && <p className={s.CHAT_NOTE}>{t("transcript.empty")}</p>}
        {historyOutlivesScreenRepaints}
        {liveThread}
      </div>
      {footer ? (
        <div ref={float} className={s.CHAT_FLOAT}>
          {latest}
          {liveStatus}
          {footer}
        </div>
      ) : (
        <>
          {latest && <div className={s.CHAT_JUMP}>{latest}</div>}
          {liveStatus}
        </>
      )}
    </div>
  )
}
