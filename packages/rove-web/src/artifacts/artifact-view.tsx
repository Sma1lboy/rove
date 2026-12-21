import { LINK } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { BridgeRequestError } from "../bridge.ts"
import { t, useLocale } from "../i18n/index.ts"
import { lastReply, requestRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { fill } from "../mods/pages-kit.ts"
import { useMode } from "../sessions/task-colors.ts"
import { MarkdownView } from "../transcript/markdown-view.tsx"
import { Pending } from "../ui/controls/stale.tsx"
import { PLACEHOLDER_LINE } from "../ui/controls/text.ts"
import { ARTIFACT_FRAME } from "../ui/shell/panel.ts"
import { ArtifactNotesBar } from "./artifact-notes-bar.tsx"
import {
  type ArtifactKind,
  MAX_PAGE_IMAGE_BYTES,
  blobType,
  bytesOf,
  htmlDocument,
  inlinePageImages,
  pageImageRefs,
  textOf,
} from "./artifact.ts"

interface FileReply {
  readonly size: number
  readonly base64: string
}

type Load =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly key: string; readonly file: FileReply; readonly stale: boolean }
  | { readonly kind: "failed"; readonly key: string; readonly text: string }

const FILE_FRESH_MS = 5_000
const MAX_SCROLL_MEMORY = 50
const artifactScrollMemory = new Map<string, number>()

export function readArtifactScroll(key: string): number {
  const hit = artifactScrollMemory.get(key)
  if (hit === undefined) return 0
  artifactScrollMemory.delete(key)
  artifactScrollMemory.set(key, hit)
  return hit
}

export function writeArtifactScroll(key: string, top: number): void {
  artifactScrollMemory.delete(key)
  artifactScrollMemory.set(key, top)
  if (artifactScrollMemory.size <= MAX_SCROLL_MEMORY) return
  const oldest = artifactScrollMemory.keys().next().value
  if (oldest !== undefined) artifactScrollMemory.delete(oldest)
}

export function clearArtifactScroll(): void {
  artifactScrollMemory.clear()
}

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
  const reloaded = !switched && prevRef.current.reloadAt !== reloadAt

  if (switched) {
    prevRef.current = { key, reloadAt }
    const cached = lastReply<FileReply>(model, "file.read", { taskId, path })
    if (cached) setLoad({ kind: "ready", key, file: cached, stale: false })
    else if (load.kind === "ready") setLoad({ ...load, stale: true })
    else setLoad({ kind: "loading" })
  }

  useEffect(() => {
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
      (err) => live && setLoad({ kind: "failed", key, text: failure(err) }),
    )
    return () => {
      live = false
    }
  }, [model, taskId, path, key, reloadAt, reloaded])
  return load
}

function usePageImages(
  model: AppModel,
  taskId: string,
  path: string,
  html: string | null,
  reloadAt?: number | string,
): ReadonlyMap<string, string> | null {
  const key = `${taskId}\0${path}\0${reloadAt}`
  const [done, setDone] = useState<{ key: string; html: string; urls: ReadonlyMap<string, string> } | null>(null)
  useEffect(() => {
    if (html === null) return
    const refs = pageImageRefs(html, path)
    if (refs.size === 0) {
      setDone({ key, html, urls: refs })
      return
    }
    let live = true
    const read = (rel: string) => model.client.request<FileReply>("file.read", { taskId, path: rel }).catch(() => null)
    const rels = [...new Set(refs.values())]
    Promise.all(rels.map(read)).then((files) => {
      if (!live) return
      const byRel = new Map<string, string>()
      let total = 0
      rels.forEach((rel, i) => {
        const f = files[i]
        if (!f || total + f.size > MAX_PAGE_IMAGE_BYTES) return
        total += f.size
        byRel.set(rel, `data:${blobType(rel.toLowerCase().endsWith(".svg") ? "svg" : "image", rel)};base64,${f.base64}`)
      })
      const urls = new Map<string, string>()
      for (const [src, rel] of refs) {
        const url = byRel.get(rel)
        if (url) urls.set(src, url)
      }
      setDone({ key, html, urls })
    })
    return () => {
      live = false
    }
  }, [model, taskId, path, html, key])
  return done && done.key === key && done.html === html ? done.urls : null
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
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ArtifactBody {...props} />
      <ArtifactNotesBar model={props.model} taskId={props.taskId} path={props.path} to={notesTo} tucked={notesTucked} />
    </div>
  )
}

function ArtifactBody({ model, taskId, path, kind, reloadAt }: ViewProps) {
  useLocale()
  const mode = useMode()
  const load = useFile(model, taskId, path, reloadAt)
  const scrollKey = `${taskId}\0${path}`
  const scroller = useRef<HTMLDivElement>(null)
  const restoredFor = useRef<string | null>(null)
  const readyBase64 = load.kind === "ready" ? load.file.base64 : null
  const readyStale = load.kind === "ready" && load.stale
  const blobBase64 = readyBase64 !== null && (kind === "svg" || kind === "image" || kind === "pdf") ? readyBase64 : null
  const url = useBlobUrl(blobBase64, kind === "md" || kind === "html" ? "" : blobType(kind, path))
  const decodedText = useMemo(
    () => (readyBase64 !== null && (kind === "md" || kind === "html") ? textOf(readyBase64) : null),
    [readyBase64, kind],
  )
  const pageHtml = kind === "html" ? decodedText : null
  const pageImages = usePageImages(model, taskId, path, pageHtml, reloadAt)
  const srcDoc = useMemo(
    () => (pageHtml !== null && pageImages ? htmlDocument(inlinePageImages(pageHtml, pageImages), mode) : undefined),
    [pageHtml, pageImages, mode],
  )
  const [frameReady, setFrameReady] = useState(false)
  const prevSrcDoc = useRef<string | undefined>(srcDoc)
  if (prevSrcDoc.current !== srcDoc) {
    prevSrcDoc.current = srcDoc
    if (frameReady) setFrameReady(false)
  }

  useLayoutEffect(() => {
    const el = scroller.current
    if (!el || load.kind !== "ready" || restoredFor.current === scrollKey) return
    restoredFor.current = scrollKey
    const saved = readArtifactScroll(scrollKey)
    if (saved > 0) el.scrollTop = saved
  }, [load.kind, scrollKey])

  if (load.kind === "loading") return <Pending rows={6} className="px-3 py-2" />
  if (load.kind === "failed") return <p className={`${PLACEHOLDER_LINE} text-error`}>{load.text}</p>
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
  if (kind === "html") {
    return (
      <iframe
        title={path}
        sandbox=""
        srcDoc={srcDoc}
        onLoad={() => setFrameReady(true)}
        className={`${ARTIFACT_FRAME} ${frameReady ? "opacity-100" : "opacity-0"}`}
      />
    )
  }
  if (!url) return null
  if (kind === "pdf") {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <a className={`${LINK} px-3 py-1 font-mono text-meta`} href={url} target="_blank" rel="noreferrer noopener">
          {t("artifact.open")}
        </a>
        <iframe title={path} src={url} className="min-h-0 w-full flex-1 border-none" />
      </div>
    )
  }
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
