import { useEffect, useMemo, useState } from "react"
import { BridgeRequestError } from "../bridge.ts"
import { t, useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { fill } from "../mods/pages-kit.ts"
import { MarkdownView } from "../transcript/markdown-view.tsx"
import { Pending, staleClass } from "../ui/stale.tsx"
import { LINK, PLACEHOLDER_LINE } from "../ui/text.ts"
import { ArtifactNotesBar } from "./artifact-notes-bar.tsx"
import { type ArtifactKind, blobType, bytesOf, htmlDocument, textOf } from "./artifact.ts"

interface FileReply {
  readonly size: number
  readonly base64: string
}

type Load =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly file: FileReply }
  | { readonly kind: "failed"; readonly text: string }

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

function useFile(model: AppModel, taskId: string, path: string, changeKey: string): Load {
  const [load, setLoad] = useState<Load>({ kind: "loading" })
  // biome-ignore lint/correctness/useExhaustiveDependencies: changeKey is a refetch trigger
  useEffect(() => {
    let live = true
    model.client.request<FileReply>("file.read", { taskId, path }).then(
      (file) => live && setLoad({ kind: "ready", file }),
      (err) => live && setLoad({ kind: "failed", text: failure(err) }),
    )
    return () => {
      live = false
    }
  }, [model, taskId, path, changeKey])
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

type ViewProps = { model: AppModel; taskId: string; path: string; kind: ArtifactKind; changeKey: string }

export function ArtifactView(props: ViewProps) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ArtifactBody {...props} />
      <ArtifactNotesBar model={props.model} taskId={props.taskId} path={props.path} />
    </div>
  )
}

function ArtifactBody({ model, taskId, path, kind, changeKey }: ViewProps) {
  useLocale()
  const load = useFile(model, taskId, path, changeKey)
  const base64 =
    load.kind === "ready" && (kind === "svg" || kind === "image" || kind === "pdf") ? load.file.base64 : null
  const url = useBlobUrl(base64, kind === "md" || kind === "html" ? "" : blobType(kind, path))
  if (load.kind === "loading") return <Pending rows={6} className="px-3 py-2" />
  if (load.kind === "failed") return <p className={`${PLACEHOLDER_LINE} text-error`}>{load.text}</p>
  if (kind === "md") {
    return (
      <div className={`min-h-0 flex-1 overflow-auto px-3 py-2 ${staleClass(false)}`}>
        <MarkdownView source={textOf(load.file.base64)} />
      </div>
    )
  }
  if (kind === "html") {
    return (
      <iframe
        title={path}
        sandbox=""
        srcDoc={htmlDocument(textOf(load.file.base64))}
        style={{ colorScheme: "light", background: "#fff" }}
        className="min-h-0 w-full flex-1 border-none"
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
    <div className={`min-h-0 flex-1 overflow-auto p-3 ${staleClass(false)}`}>
      <img src={url} alt={path} className="max-w-full" />
    </div>
  )
}
