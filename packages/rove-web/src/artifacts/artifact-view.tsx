import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { LINK } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { type RefObject, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { fileLinks } from "../docs/doc-links.tsx"
import { fileByHand } from "../files/cut-short.ts"
import { useOpenedAgain } from "../files/open-again.ts"
import { t, useLocale } from "../i18n/index.ts"
import { requireChunk } from "../lib/chunk-load.ts"
import { lastReply, requestRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { fileMedia } from "../transcript/chat-images.tsx"
import { ImagesContext } from "../transcript/markdown-view.tsx"
import { LongMarkdown, useLongScroll } from "../transcript/markdown/long-markdown.tsx"
import { PathLinksContext } from "../transcript/markdown/markdown-body.tsx"
import { MermaidFile } from "../transcript/mermaid/mermaid-block.tsx"
import { Pending } from "../ui/controls/stale.tsx"
import { ARTIFACT_NOTE } from "../ui/shell/panel.ts"
import { ArtifactNotesBar } from "./artifact-notes-bar.tsx"
import { readArtifactScroll, writeArtifactScroll } from "./artifact-scroll.ts"
import { type ArtifactKind, type DrawnKind, blobType, bytesOf, isDataKind, isMedia, textOf } from "./artifact.ts"
import { UNSETTLED, fileShown, isGone, rereadEvery, useLiveReload, useReadAgain } from "./live-reload.ts"
import { LocalMedia } from "./media.tsx"
import { type FileReply, type PageBundle, svgIsLive, svgPage } from "./page-bundle.ts"
import { PageView } from "./page-view.tsx"
import { isFileError, readFailure } from "./read-failure.ts"

const DataFileView = lazy(() => requireChunk(import("./data/data-view.tsx")).then((m) => ({ default: m.DataFileView })))

type Load =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly key: string; readonly file: FileReply; readonly stale: boolean }
  | { readonly kind: "failed"; readonly key: string; readonly text: string }

const FILE_FRESH_MS = 5_000

function useFile(
  model: AppModel,
  taskId: string,
  path: string,
  asked: string,
): Load & { readonly retry: () => void } {
  const { again, failed, readAgain } = useReadAgain(model.client)
  const reloadAt = `${asked}|${again}`
  const key = `${taskId}\0${path}`
  const [load, setLoad] = useState<Load>(() => {
    const cached = lastReply<FileReply>(model, "file.read", { taskId, path })
    return cached ? { kind: "ready", key, file: cached, stale: false } : { kind: "loading" }
  })
  useOpenedAgain(taskId, path, load.kind === "failed" && readAgain)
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
        fileShown(taskId, path, file.version)
        setLoad((prev) =>
          prev.kind === "ready" && prev.key === key && prev.file.base64 === file.base64 && !prev.stale
            ? prev
            : { kind: "ready", key, file, stale: false },
        )
      },
      (err) => {
        if (!live) return
        failed(err)
        if (isGone(err)) fileShown(taskId, path, null)
        else if (!isFileError(err)) fileShown(taskId, path, UNSETTLED)
        setLoad((prev) =>
          prev.kind === "ready" && prev.key === key && !prev.stale && !isFileError(err)
            ? prev
            : { kind: "failed", key, text: readFailure(err) },
        )
      },
    )
    return () => {
      live = false
    }
  }, [model, taskId, path, key, reloadAt, failed])
  const retry = () => {
    fileByHand(path)
    readAgain()
  }
  return { ...load, retry }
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
  const { kind, taskId, path } = props
  return (
    <div ref={box} className="flex min-h-0 min-w-0 flex-1 flex-col">
      {isDataKind(kind) ? (
        <Suspense fallback={<Pending rows={6} className="px-3 py-2" />}>
          <DataFileView key={`${taskId}\0${path}`} {...props} kind={kind} reloadAt={`${props.reloadAt}`} />
        </Suspense>
      ) : isMedia(kind) ? (
        <LocalMedia
          key={`${taskId}\0${path}`}
          reloadAt={`${props.reloadAt}`}
          client={props.model.client}
          source={{ taskId: props.taskId, path: props.path }}
          kind={kind}
        />
      ) : (
        <ArtifactBody {...props} kind={kind} box={box} linksTo={notesTo ?? props} />
      )}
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
  linksTo,
}: Omit<ViewProps, "kind"> & {
  kind: DrawnKind
  box: RefObject<HTMLElement | null>
  linksTo: { readonly taskId: string; readonly path: string }
}) {
  useLocale()
  const links = useMemo(() => fileLinks(model, linksTo.taskId, linksTo.path), [model, linksTo.taskId, linksTo.path])
  const [every, setEvery] = useState(rereadEvery(0, 1))
  const cue = useLiveReload(model, taskId, kind === "html" || kind === "svg" ? every : null, box)
  const onRead = useCallback((page: PageBundle) => setEvery(rereadEvery(page.bytes, page.reads)), [])
  const reload = `${reloadAt}|${cue}`
  const load = useFile(model, taskId, path, reload)
  const media = useMemo(
    () => fileMedia(model, linksTo.taskId, linksTo.path, reload),
    [model, linksTo.taskId, linksTo.path, reload],
  )
  const scrollKey = `${taskId}\0${path}`
  const scroller = useRef<HTMLDivElement>(null)
  const readyBase64 = load.kind === "ready" ? load.file.base64 : null
  const readyStale = load.kind === "ready" && load.stale
  const decodedText = useMemo(
    () => (readyBase64 !== null && kind !== "image" && kind !== "pdf" ? textOf(readyBase64) : null),
    [readyBase64, kind],
  )
  const page = useMemo(() => {
    if (decodedText === null || kind === "md" || kind === "mermaid") return null
    if (kind === "html") return decodedText
    return svgIsLive(decodedText) ? svgPage(decodedText) : null
  }, [decodedText, kind])
  const drawn = kind === "image" || kind === "pdf" || (kind === "svg" && page === null)
  const url = useBlobUrl(
    drawn ? readyBase64 : null,
    kind === "svg" || kind === "image" || kind === "pdf" ? blobType(kind, path) : "",
  )

  const scrollable = load.kind === "ready" && (kind === "md" || kind === "mermaid" || url !== null)
  const { onScroll, onReady } = useLongScroll(
    scroller,
    load.kind === "ready" ? load.key : scrollKey,
    scrollable,
    kind === "md",
    readArtifactScroll,
    writeArtifactScroll,
  )

  if (load.kind === "loading") return <Pending rows={6} className="px-3 py-2" />
  if (load.kind === "failed")
    return (
      <ErrorLine className="mx-2.5 my-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="min-w-0">{load.text}</span>
        <Button onClick={load.retry}>{t("settings.retry")}</Button>
      </ErrorLine>
    )
  if (kind === "md" || kind === "mermaid") {
    return (
      <div
        ref={scroller}
        className={`min-h-0 flex-1 overflow-auto px-3 py-2 ${staleClass(readyStale)}`}
        onScroll={onScroll}
        data-file-text=""
      >
        {kind === "md" ? (
          <PathLinksContext.Provider value={links}>
            <ImagesContext.Provider value={media}>
              <LongMarkdown
                key={load.key}
                source={decodedText ?? ""}
                placeKey={load.key}
                scrolled={readArtifactScroll(load.key) > 0}
                onReady={onReady}
              />
            </ImagesContext.Provider>
          </PathLinksContext.Provider>
        ) : (
          <MermaidFile key={load.key} source={decodedText ?? ""} />
        )}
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
    <div ref={scroller} className={`min-h-0 flex-1 overflow-auto p-3 ${staleClass(readyStale)}`} onScroll={onScroll}>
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
