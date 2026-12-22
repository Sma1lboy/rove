import { LINK } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { BridgeRequestError } from "../bridge.ts"
import { t, useLocale } from "../i18n/index.ts"
import { lastReply, requestRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { fill } from "../mods/pages-kit.ts"
import { MarkdownView } from "../transcript/markdown-view.tsx"
import { Pending } from "../ui/controls/stale.tsx"
import { ARTIFACT_NOTE } from "../ui/shell/panel.ts"
import { ArtifactNotesBar } from "./artifact-notes-bar.tsx"
import { readArtifactScroll, writeArtifactScroll } from "./artifact-scroll.ts"
import { type ArtifactKind, blobType, bytesOf, textOf } from "./artifact.ts"
import { rereadEvery, useLiveReload } from "./live-reload.ts"
import { type FileReply, type PageBundle, svgIsLive, svgPage } from "./page-bundle.ts"
import { PageView } from "./page-view.tsx"

type Load =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly key: string; readonly file: FileReply; readonly stale: boolean }
  | { readonly kind: "failed"; readonly key: string; readonly text: string }

const FILE_FRESH_MS = 5_000
const FILE_ERRORS: readonly string[] = ["TOO_LARGE", "NOT_PREVIEWABLE", "NOT_FOUND"]
const isFileError = (err: unknown): boolean => err instanceof BridgeRequestError && FILE_ERRORS.includes(err.code)

function failure(err: unknown): string {
  if (err instanceof BridgeRequestError) {
    if (err.code === "TOO_LARGE") {
      const size = err.detail?.size
      return fill(t("artifact.tooLarge"), {
        size: typeof size === "number" ? `${(size / 1_048_576).toFixed(1)} MB` : "5 MB+",
      })
    }
    if (err.code === "NOT_PREVIEWABLE") return t("artifact.notPreviewable")
    if (err.code === "NOT_FOUND") return t("artifact.gone")
  }
  return fill(t("artifact.failed"), { error: err instanceof Error ? err.message : String(err) })
}

function useFile(model: AppModel, taskId: string, path: string, reloadAt?: number | string): Load {
  const key = `${taskId}\0${path}`
  const [load, setLoad] = useState<Load>(() => {
    const cached = lastReply<FileReply>(model, "file.read", { taskId, path })
    return cached ? { kind: "ready", key, file: cached, stale: false } : { kind: "loading" }
  })
  const prevRef = useRef({ key, reloadAt })
  const switched = prevRef.current.key !== key

  if (switched) {
    prevRef.current = { key, reloadAt }
    const cached = lastReply<FileReply>(model, "file.read", { taskId, path })
    if (cached) setLoad({ kind: "ready", key, file: cached, stale: false })
    else if (load.kind === "ready") setLoad({ ...load, stale: true })
    else setLoad({ kind: "loading" })
  }

  useEffect(() => {
    const reloaded = prevRef.current.reloadAt !== reloadAt
    prevRef.current = { key, reloadAt }
    let live = true
    requestRemembered<FileReply>(
      model,
      "file.read",
      { taskId, path },
      reloaded ? undefined : { freshMs: FILE_FRESH_MS },
    ).then(
      (file) => {
        if (!live) return
        setLoad((prev) =>
          prev.kind === "ready" && prev.key === key && prev.file.base64 === file.base64 && !prev.stale
            ? prev
            : { kind: "ready", key, file, stale: false },
        )
      },
      (err) =>
        live &&
        setLoad((prev) =>
          prev.kind === "ready" && prev.key === key && !prev.stale && !isFileError(err)
            ? prev
            : { kind: "failed", key, text: failure(err) },
        ),
    )
    return () => {
      live = false
    }
  }, [model, taskId, path, key, reloadAt])
  return load
}

export function useBlobUrl(base64: string | null, type: string): string | null {
  const url = useMemo(
    () => (base64 === null ? null : URL.createObjectURL(new Blob([bytesOf(base64)], { type }))),
    [base64, type],
  )
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url])
  return url
}

type ViewProps = {
  model: AppModel
  taskId: string
  path: string
  kind: ArtifactKind
  reloadAt?: number | string
}

export function ArtifactView({
  notesTucked,
  notesTo,
  ...props
}: ViewProps & { notesTucked?: boolean; notesTo?: { readonly taskId: string; readonly path: string } }) {
  const box = useRef<HTMLDivElement>(null)
  return (
    <div ref={box} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ArtifactBody {...props} box={box} />
      <ArtifactNotesBar model={props.model} taskId={props.taskId} path={props.path} to={notesTo} tucked={notesTucked} />
    </div>
  )
}

function ArtifactBody({
  model,
  taskId,
  path,
  kind,
  reloadAt,
  box,
}: ViewProps & { box: RefObject<HTMLElement | null> }) {
  useLocale()
  const [every, setEvery] = useState(rereadEvery(0, 1))
  const cue = useLiveReload(model, taskId, kind === "html" || kind === "svg" ? every : null, box)
  const onRead = useCallback((page: PageBundle) => setEvery(rereadEvery(page.bytes, page.reads)), [])
  const reload = `${reloadAt}|${cue}`
  const load = useFile(model, taskId, path, reload)
  const scrollKey = `${taskId}\0${path}`
  const scroller = useRef<HTMLDivElement>(null)
  const restoredFor = useRef<string | null>(null)
  const readyBase64 = load.kind === "ready" ? load.file.base64 : null
  const readyStale = load.kind === "ready" && load.stale
  const decodedText = useMemo(
    () => (readyBase64 !== null && (kind === "md" || kind === "html" || kind === "svg") ? textOf(readyBase64) : null),
    [readyBase64, kind],
  )
  const page = useMemo(() => {
    if (decodedText === null || kind === "md") return null
    if (kind === "html") return decodedText
    return svgIsLive(decodedText) ? svgPage(decodedText) : null
  }, [decodedText, kind])
  const drawn = kind === "image" || kind === "pdf" || (kind === "svg" && page === null)
  const url = useBlobUrl(drawn ? readyBase64 : null, kind === "md" || kind === "html" ? "" : blobType(kind, path))

  useLayoutEffect(() => {
    const el = scroller.current
    if (!el || load.kind !== "ready" || restoredFor.current === scrollKey) return
    restoredFor.current = scrollKey
    const saved = readArtifactScroll(scrollKey)
    if (saved > 0) el.scrollTop = saved
  }, [load.kind, scrollKey])

  if (load.kind === "loading") return <Pending rows={6} className="px-3 py-2" />
  if (load.kind === "failed") return <ErrorLine className="mx-2.5 my-3">{load.text}</ErrorLine>
  if (kind === "md") {
    return (
      <div
        ref={scroller}
        className={`min-h-0 flex-1 overflow-auto px-3 py-2 ${staleClass(readyStale)}`}
        onScroll={(e) => writeArtifactScroll(scrollKey, e.currentTarget.scrollTop)}
      >
        <MarkdownView source={decodedText ?? ""} />
      </div>
    )
  }
  if (page !== null) {
    return (
      <PageView
        key={load.key}
        model={model}
        taskId={taskId}
        path={load.key.slice(load.key.indexOf("\0") + 1)}
        source={page}
        stale={readyStale}
        reloadAt={reload}
        onRead={onRead}
      />
    )
  }
  if (!url) return null
  if (kind === "pdf") return <PdfView path={path} url={url} />
  return (
    <div
      ref={scroller}
      className={`min-h-0 flex-1 overflow-auto p-3 ${staleClass(readyStale)}`}
      onScroll={(e) => writeArtifactScroll(scrollKey, e.currentTarget.scrollTop)}
    >
      <img src={url} alt={path} className="max-w-full" />
    </div>
  )
}

function PdfView({ path, url }: { path: string; url: string }) {
  const [blocked, setBlocked] = useState(navigator.pdfViewerEnabled === false)
  useEffect(() => {
    const onBlocked = (event: SecurityPolicyViolationEvent) => {
      if (event.effectiveDirective === "frame-src" && event.blockedURI.startsWith("blob")) setBlocked(true)
    }
    document.addEventListener("securitypolicyviolation", onBlocked)
    return () => document.removeEventListener("securitypolicyviolation", onBlocked)
  }, [])
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <a className={`${LINK} px-3 py-1 font-mono text-meta`} href={url} target="_blank" rel="noreferrer noopener">
        {t("artifact.open")}
      </a>
      {blocked ? (
        <p className={ARTIFACT_NOTE}>{t("artifact.pdfElsewhere")}</p>
      ) : (
        <iframe title={path} src={url} className="min-h-0 w-full flex-1 border-none" />
      )}
    </div>
  )
}
