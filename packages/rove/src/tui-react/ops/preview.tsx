/** @jsxImportSource @opentui/react */

import { type DiffRenderable, TextAttributes } from "@opentui/core"
import { useRenderer } from "@opentui/react"
import { bindByIds } from "@sma1lboy/rove-client/keys/keybindings.ts"
import { execHostForWorktreePath } from "@sma1lboy/rove-core/exec/resolve.ts"
import { openExternally } from "@sma1lboy/rove-core/lib/node/process/open-path-external.ts"
import { formatBytes } from "@sma1lboy/rove-core/lib/pure/display/format-bytes.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { worktreeFilePath } from "@sma1lboy/rove-core/worktree/content.ts"
import type { DiffReviewApi } from "@sma1lboy/rove-core/worktree/diff-comments.ts"
import {
  type PatchNote,
  type PreviewData,
  contentFirstLine,
  filetypeOf,
  isCombinedPathspec,
  isImagePath,
  loadPreviewData,
  patchFirstLine,
  unifiedDiffFiles,
} from "@sma1lboy/rove-core/worktree/preview-core.ts"
import { useEffect, useMemo, useRef, useState } from "react"
import { remotePreview } from "../../machines/remote-worktree.ts"
import { buildSyntaxStyle } from "../../tui/ops/preview-syntax"
import { useDiffInks } from "../context/diff-inks"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import { pageCloseBindings, useBindings } from "../lib/keymap"
import { useDiffReview } from "./preview-review"

export interface OpsPreviewArgs {
  readonly worktree: string
  readonly relPath: string
  readonly base?: string
  readonly onClose?: () => void
  readonly focused?: boolean
  readonly review?: DiffReviewApi
  readonly remote?: { readonly machine: string; readonly taskId: string }
}

export function PreviewScreen(props: OpsPreviewArgs) {
  const { theme } = useTheme()
  const inks = useDiffInks()
  const pair = {
    addedSignColor: inks.added,
    removedSignColor: inks.removed,
    addedBg: inks.addedBg,
    removedBg: inks.removedBg,
  }
  const t = useT()
  const renderer = useRenderer()
  const style = useMemo(() => buildSyntaxStyle(theme, renderer.nativeScene), [theme, renderer])
  const combined = isCombinedPathspec(props.relPath)
  const pathspecLabel = props.relPath === "." ? t("ops.preview.allFiles") : props.relPath

  const identity = JSON.stringify([props.worktree, props.relPath, props.base])
  const [loaded, setLoaded] = useState<{ identity: string; data: PreviewData } | null>(null)
  const data = loaded?.identity === identity ? loaded.data : null
  const filetype = filetypeOf(
    props.relPath,
    data?.kind === "code" ? contentFirstLine(data.text) : data?.kind === "diff" ? patchFirstLine(data.text) : undefined,
  )
  const [reloadTick, setReloadTick] = useState(0)
  const base = props.base
  // biome-ignore lint/correctness/useExhaustiveDependencies: reloadTick is a TRIGGER — the effect body doesn't read it.
  useEffect(() => {
    let disposed = false
    const remote = props.remote
    void (
      remote
        ? remotePreview(remote.machine, remote.taskId, props.relPath, base)
        : loadPreviewData(props.worktree, props.relPath, base ? { base } : undefined)
    )
      .then((d) => {
        if (!disposed) setLoaded({ identity, data: d })
      })
      .catch((error: unknown) => {
        if (!disposed) setLoaded({ identity, data: { kind: "error", message: errorMessage(error) } })
      })
    return () => {
      disposed = true
    }
  }, [props.worktree, props.relPath, base, reloadTick, identity])

  const canSystemOpen =
    (data?.kind === "binary" || (data?.kind === "patch-note" && data.note.kind === "binary")) &&
    !execHostForWorktreePath(props.worktree).isRemote

  const files = useMemo(() => (combined && data?.kind === "diff" ? unifiedDiffFiles(data.text) : []), [combined, data])
  const listedOnly = files.filter((file) => file.note?.kind === "large" || file.note?.kind === "unlisted").length
  const diffRef = useRef<DiffRenderable | null>(null)
  const review = useDiffReview({
    review: combined ? undefined : props.review,
    relPath: props.relPath,
    worktree: props.worktree,
    diffText: data?.kind === "diff" ? data.text : null,
    focused: props.focused ?? true,
    diffRef,
  })

  const noteLabel = (note: PatchNote, path: string): string => {
    switch (note.kind) {
      case "mode":
        return t("ops.preview.modeChanged", { from: note.from, to: note.to })
      case "rename":
        return t("ops.preview.renamedFrom", { origPath: note.from })
      case "empty-file":
        return t(note.change === "added" ? "ops.preview.emptyAdded" : "ops.preview.emptyDeleted")
      case "large":
        return t("ops.preview.large", { added: note.added, deleted: note.deleted })
      case "unlisted":
        return t("ops.preview.unlisted")
      case "repo":
        return t("ops.preview.repo")
      case "binary":
        return t(isImagePath(path) ? "ops.preview.imageChanged" : "ops.preview.binaryChanged")
    }
  }

  const onClose = props.onClose ?? (() => process.exit(0))
  useBindings(() => ({
    enabled: props.focused ?? true,
    bindings: [
      ...pageCloseBindings(onClose),
      ...bindByIds({ "diff.review.reload": () => setReloadTick((tick) => tick + 1) }),
      ...(canSystemOpen
        ? [
            {
              key: "o",
              cmd: () => {
                const abs = worktreeFilePath(props.worktree, props.relPath)
                if (abs) openExternally(abs)
              },
            },
          ]
        : []),
    ],
  }))

  return (
    <box flexDirection="column" flexGrow={1} backgroundColor={theme.background}>
      <box
        flexDirection="row"
        gap={1}
        paddingLeft={1}
        paddingRight={1}
        flexShrink={0}
        backgroundColor={theme.background}
      >
        <text fg={theme.accent}>{pathspecLabel}</text>
        <text fg={theme.textMuted}>
          {data?.kind === "diff"
            ? base
              ? t("ops.preview.diffVsBase", { base })
              : t("ops.preview.diffVsHead")
            : data?.kind === "binary"
              ? t(data.image ? "ops.preview.image" : "ops.preview.binary")
              : data?.kind === "patch-note"
                ? noteLabel(data.note, props.relPath)
                : data?.kind === "error"
                  ? t("ops.preview.previewFailed")
                  : t("ops.preview.file")}
        </text>
        {data?.kind === "diff" && data.origPath != null ? (
          <text fg={theme.textMuted}>{t("ops.preview.renamedFrom", { origPath: data.origPath })}</text>
        ) : null}
        <text fg={theme.textMuted}>{t("ops.preview.closeHint")}</text>
        {listedOnly > 0 ? (
          <text fg={theme.warning}>
            {listedOnly === 1 ? t("ops.preview.listedOnlyOne") : t("ops.preview.listedOnly", { count: listedOnly })}
          </text>
        ) : combined ? (
          <text fg={theme.textMuted}>{t("ops.preview.notesPerFile")}</text>
        ) : null}
      </box>
      <box flexGrow={1} overflow="hidden">
        {data == null ? (
          <text fg={theme.textMuted}>{t("ops.preview.loading")}</text>
        ) : data.kind === "error" ? (
          <box flexDirection="column" paddingLeft={1} paddingTop={1} gap={1}>
            <text fg={theme.error} wrapMode="word">
              {data.message}
            </text>
            <text fg={theme.textMuted}>{t("ops.preview.retryHint")}</text>
          </box>
        ) : data.kind === "patch-note" ? (
          <box flexDirection="column" paddingLeft={1} paddingTop={1} gap={1}>
            <text fg={theme.text}>
              {noteLabel(data.note, props.relPath)}
              {data.note.kind === "binary" && data.sizeBytes != null ? ` · ${formatBytes(data.sizeBytes)}` : ""}
            </text>
            {canSystemOpen ? <text fg={theme.textMuted}>{t("ops.preview.openHint")}</text> : null}
          </box>
        ) : data.kind === "empty" ? (
          <box paddingLeft={1} paddingTop={1}>
            <text fg={theme.textMuted}>{t("ops.preview.noChanges", { pathspec: pathspecLabel })}</text>
          </box>
        ) : data.kind === "binary" ? (
          <box flexDirection="column" paddingLeft={1} paddingTop={1} gap={1}>
            <text fg={theme.text}>
              {t(data.image ? "ops.preview.image" : "ops.preview.binary")}
              {data.sizeBytes != null ? ` · ${formatBytes(data.sizeBytes)}` : ""}
            </text>
            <text fg={theme.textMuted}>
              {canSystemOpen ? t("ops.preview.openHint") : t("ops.preview.noTextPreview")}
            </text>
          </box>
        ) : data.kind === "diff" && combined ? (
          <scrollbox
            flexGrow={1}
            backgroundColor={theme.background}
            verticalScrollbarOptions={{ trackOptions: { foregroundColor: "transparent" } }}
          >
            {files.map((file) => (
              <box key={file.path} flexDirection="column" flexShrink={0} paddingBottom={1}>
                <text fg={theme.accent} attributes={TextAttributes.BOLD} wrapMode="none">
                  {file.path}
                </text>
                {file.note ? (
                  <text fg={theme.textMuted} wrapMode="none">
                    {`  ${noteLabel(file.note, file.path)}`}
                  </text>
                ) : (
                  <box height={file.lines} flexShrink={0}>
                    <diff
                      {...pair}
                      diff={file.text}
                      view="unified"
                      wrapMode="none"
                      filetype={filetypeOf(file.path, patchFirstLine(file.text))}
                      syntaxStyle={style}
                      showLineNumbers={true}
                    />
                  </box>
                )}
              </box>
            ))}
          </scrollbox>
        ) : data.kind === "diff" ? (
          <diff
            {...pair}
            ref={(r: DiffRenderable | null) => {
              diffRef.current = r
            }}
            diff={data.text}
            view="unified"
            wrapMode="none"
            filetype={filetype}
            syntaxStyle={style}
            showLineNumbers={true}
          />
        ) : data.text.length === 0 ? (
          <text fg={theme.textMuted}>{t("ops.preview.emptyFile")}</text>
        ) : (
          <code content={data.text} filetype={filetype} syntaxStyle={style} />
        )}
      </box>
      {review.footer}
    </box>
  )
}
