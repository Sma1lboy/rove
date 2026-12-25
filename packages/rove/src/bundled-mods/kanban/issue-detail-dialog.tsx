/** @jsxImportSource @opentui/react */
import { TextAttributes, type TextareaRenderable } from "@opentui/core"
import type { IssueChatPlacement } from "@sma1lboy/rove-core/state/issues/issue-chat.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/task.ts"
import type { IssueStatus } from "@sma1lboy/rove-daemon/daemon/stores/issues-store.ts"
import { useRef, useState } from "react"
import type { DialogContext } from "../../tui-react/ui/dialog"
import { host, hostFn } from "./host"
import type { IssueDetailOptions, IssueDetailOutcome, IssueDraft } from "./issue-detail-contract"
import { IssueEventsSection } from "./issue-detail-parts"

const withImagePlaceholders = hostFn((h) => h.issues.withImagePlaceholders)
const stripNewlines = hostFn((h) => h.text.stripNewlines)
const asAttachmentPaths = hostFn((h) => h.attachments.asAttachmentPaths)
const captureClipboardAttachment = hostFn((h) => h.attachments.captureClipboardAttachment)
const usePromptPaste = hostFn((h) => h.attachments.usePromptPaste)
const useTheme = hostFn((h) => h.theme.useTheme)
const useT = hostFn((h) => h.i18n.useT)
const useBindings = hostFn((h) => h.keymap.useBindings)
const showDialog = hostFn((h) => h.dialog.showDialog)
const useDialog = hostFn((h) => h.dialog.useDialog)
const useDialogPaddingX = hostFn((h) => h.dialog.useDialogPaddingX)
const useTerminalSize = hostFn((h) => h.layout.useTerminalSize)
const DialogBody = hostFn((h) => h.dialog.DialogBody)
const ChipButton = hostFn((h) => h.dialog.ChipButton)
const ChipRow = hostFn((h) => h.dialog.ChipRow)
const DialogField = hostFn((h) => h.dialog.DialogField)
const DialogFooter = hostFn((h) => h.dialog.DialogFooter)
const DialogHeader = hostFn((h) => h.dialog.DialogHeader)
const DialogSection = hostFn((h) => h.dialog.DialogSection)
const getLastEnginePick = hostFn((h) => h.engines.getLastEnginePick)
const useEnginePins = hostFn((h) => h.engines.useEnginePins)
const ModelSection = hostFn((h) => h.engines.ModelSection)
const EffortSection = hostFn((h) => h.engines.EffortSection)

export type { IssueDetailOptions, IssueDetailOutcome } from "./issue-detail-contract"

type Field =
  | "title"
  | "description"
  | "status"
  | "engine"
  | "model"
  | "effort"
  | "workspace"
  | "jump"
  | "open"
  | "unlink"

const DESCRIPTION_ROWS = 8

export function IssueDetailDialogView(
  props: IssueDetailOptions & {
    onSubmit: (outcome: IssueDetailOutcome) => void
    onCancel: () => void
  },
) {
  const dialog = useDialog()
  const { theme } = useTheme()
  const t = useT()
  const padX = useDialogPaddingX()
  const rows = useTerminalSize().height
  const { ISSUE_CHAT_PLACEMENTS, ISSUE_STATUSES } = host().issues
  const issue = props.issue
  const create = props.mode === "create"
  const linkedTaskId = !create && issue.taskId && issue.taskId !== "" ? issue.taskId : null
  const startable = create || (!linkedTaskId && issue.status !== "done")

  const [vendor, setVendor] = useState<VendorId>(props.defaultVendor)
  const pins = useEnginePins(vendor, getLastEnginePick)
  const [placement, setPlacement] = useState<IssueChatPlacement>(ISSUE_CHAT_PLACEMENTS[0] ?? "worktree")
  const [jump, setJump] = useState(false)
  const form = host().drafts.useFormDraft(props.draftKey, { title: issue.title, body: issue.body })
  const { title: draftTitle, body: draftBody } = form.now
  const setDraftTitle = (title: string) => form.patch({ title })
  const setDraftBody = (body: string) => form.patch({ body })
  const [draftStatus, setDraftStatus] = useState<IssueStatus>(issue.status)
  const [field, setField] = useState<Field>(
    create ? "title" : startable ? "workspace" : linkedTaskId ? "open" : "title",
  )

  const bodyEl = useRef<TextareaRenderable | null>(null)

  const fields: readonly Field[] = create
    ? ["title", "description", "engine", ...pins.fields, "workspace", "jump"]
    : startable
      ? ["title", "description", "status", "engine", ...pins.fields, "workspace", "jump"]
      : linkedTaskId
        ? ["title", "description", "status", "open", "unlink"]
        : ["title", "description", "status"]

  function insertPlaceholders(paths: readonly string[]): void {
    if (paths.length === 0) return
    const next = withImagePlaceholders(bodyEl.current?.plainText ?? draftBody, paths)
    bodyEl.current?.setText(next)
    setDraftBody(next)
  }

  usePromptPaste(true, (text, event) => {
    const paths = asAttachmentPaths(text)
    if (!paths) return
    event.preventDefault()
    insertPlaceholders(paths)
  })

  function pasteClipboardImage(): void {
    void captureClipboardAttachment().then((path) => {
      if (path) insertPlaceholders([path])
    })
  }

  function cycleField(dir: 1 | -1): void {
    setField((current) => {
      const i = Math.max(0, fields.indexOf(current))
      return fields[(i + dir + fields.length) % fields.length] ?? "title"
    })
  }

  function stepEngine(dir: 1 | -1): void {
    const list = props.engines
    if (list.length === 0) return
    setVendor((v) => {
      const i = Math.max(0, list.indexOf(v))
      return list[(i + dir + list.length) % list.length] ?? v
    })
  }

  function stepPlacement(dir: 1 | -1): void {
    setPlacement((p) => {
      const i = ISSUE_CHAT_PLACEMENTS.indexOf(p)
      return ISSUE_CHAT_PLACEMENTS[(i + dir + ISSUE_CHAT_PLACEMENTS.length) % ISSUE_CHAT_PLACEMENTS.length] ?? p
    })
  }

  function draft(): IssueDraft {
    return {
      title: draftTitle.trim() || issue.title,
      body: bodyEl.current?.plainText ?? draftBody,
      status: draftStatus,
    }
  }

  function stepStatus(dir: 1 | -1): void {
    setDraftStatus((s) => {
      const i = Math.max(0, ISSUE_STATUSES.indexOf(s))
      return ISSUE_STATUSES[(i + dir + ISSUE_STATUSES.length) % ISSUE_STATUSES.length] ?? s
    })
  }

  function requireTitle(): boolean {
    if (draftTitle.trim().length > 0) return true
    setField("title")
    return false
  }

  function commit(): void {
    if (create) {
      if (!requireTitle()) return
      const { title, body } = draft()
      props.onSubmit({ kind: "create", start: { vendor, pins: pins.picked(), placement, jump }, title, body })
    } else if (startable) {
      props.onSubmit({ kind: "start", vendor, pins: pins.picked(), placement, jump, ...draft() })
    } else if (linkedTaskId) {
      props.onSubmit({ kind: "open", taskId: linkedTaskId, ...draft() })
    } else {
      return
    }
    dialog.clear()
  }

  function saveOnly(): void {
    if (!create || !requireTitle()) return
    const { title, body } = draft()
    props.onSubmit({ kind: "create", start: null, title, body })
    dialog.clear()
  }

  function unlink(): void {
    props.onSubmit({ kind: "unlink", ...draft() })
    dialog.clear()
  }

  function close(): void {
    if (create) props.onCancel()
    else props.onSubmit({ kind: "close", ...draft() })
    dialog.clear()
  }

  useBindings(() => ({
    bindings: [
      { key: "escape", cmd: () => close() },
      { key: "tab", cmd: () => cycleField(1) },
      { key: "shift+tab", cmd: () => cycleField(-1) },
      { key: "ctrl+return", cmd: () => commit() },
      ...(create ? [{ key: "ctrl+s", cmd: () => saveOnly() }] : []),
      { key: "ctrl+v", cmd: () => pasteClipboardImage() },
      ...(field === "status"
        ? [
            { key: "left", cmd: () => stepStatus(-1) },
            { key: "right", cmd: () => stepStatus(1) },
            { key: "h", cmd: () => stepStatus(-1) },
            { key: "l", cmd: () => stepStatus(1) },
          ]
        : []),
      ...(field === "engine"
        ? [
            { key: "left", cmd: () => stepEngine(-1) },
            { key: "right", cmd: () => stepEngine(1) },
            { key: "h", cmd: () => stepEngine(-1) },
            { key: "l", cmd: () => stepEngine(1) },
            { key: "return", cmd: () => commit() },
          ]
        : []),
      ...(field === "model"
        ? [
            { key: "up", cmd: () => pins.model.moveCursor(-1) },
            { key: "down", cmd: () => pins.model.moveCursor(1) },
          ]
        : []),
      ...(field === "effort"
        ? [
            { key: "left", cmd: () => pins.stepEffort(-1) },
            { key: "right", cmd: () => pins.stepEffort(1) },
            { key: "h", cmd: () => pins.stepEffort(-1) },
            { key: "l", cmd: () => pins.stepEffort(1) },
            { key: "return", cmd: () => commit() },
          ]
        : []),
      ...(field === "workspace"
        ? [
            { key: "up", cmd: () => stepPlacement(-1) },
            { key: "down", cmd: () => stepPlacement(1) },
            { key: "return", cmd: () => commit() },
          ]
        : []),
      ...(field === "jump"
        ? [
            { key: "left", cmd: () => setJump((v) => !v) },
            { key: "right", cmd: () => setJump((v) => !v) },
            { key: "h", cmd: () => setJump((v) => !v) },
            { key: "l", cmd: () => setJump((v) => !v) },
            { key: "return", cmd: () => commit() },
          ]
        : []),
      ...(field === "open" ? [{ key: "return", cmd: () => commit() }] : []),
      ...(field === "unlink" ? [{ key: "return", cmd: () => unlink() }] : []),
    ],
  }))

  const statusFg =
    draftStatus === "done"
      ? theme.success
      : draftStatus === "hold"
        ? theme.warning
        : draftStatus === "doing"
          ? theme.accent
          : theme.textMuted

  return (
    <box paddingLeft={padX} paddingRight={padX} flexShrink={1} overflow="hidden">
      {create ? (
        <DialogHeader title={t("kanban.detail.newStory")} onClose={() => close()} />
      ) : (
        <DialogHeader onClose={() => close()}>
          <box flexDirection="row" gap={2}>
            <text fg={theme.textMuted} attributes={TextAttributes.BOLD} wrapMode="none">
              #{issue.id}
            </text>
            <text fg={statusFg} attributes={TextAttributes.BOLD} wrapMode="none">
              {t(`kanban.detail.status.${draftStatus}`)}
            </text>
            <text fg={theme.textMuted} wrapMode="none">
              {t("kanban.detail.created", { date: issue.created })}
            </text>
            {linkedTaskId ? (
              <text fg={theme.accent} wrapMode="none">
                {t("kanban.detail.linked")}
              </text>
            ) : null}
          </box>
        </DialogHeader>
      )}
      <DialogBody>
        <DialogSection
          label={t("kanban.detail.titleLabel")}
          focused={field === "title"}
          onPress={() => setField("title")}
        >
          <DialogField focused={field === "title"}>
            <input
              value={draftTitle}
              focused={field === "title"}
              onMouseUp={() => setField("title")}
              onInput={(v: string) => setDraftTitle(stripNewlines(v))}
              onSubmit={() => setField("description")}
            />
          </DialogField>
        </DialogSection>

        <DialogSection
          label={t("kanban.detail.description")}
          focused={field === "description"}
          hint={t("kanban.detail.attachHint")}
          onPress={() => setField("description")}
        >
          <DialogField focused={field === "description"}>
            <textarea
              ref={(el: TextareaRenderable | null) => {
                bodyEl.current = el
              }}
              initialValue={form.opened.body}
              placeholder={t("kanban.detail.noDescription")}
              focused={field === "description"}
              height={Math.max(3, Math.min(DESCRIPTION_ROWS, rows - 35))}
              wrapMode="word"
              onMouseUp={() => setField("description")}
              onContentChange={() => setDraftBody(bodyEl.current?.plainText ?? "")}
            />
          </DialogField>
        </DialogSection>

        {create ? null : (
          <DialogSection
            label={t("kanban.detail.statusLabel")}
            focused={field === "status"}
            hint="←/→"
            paddingBottom={1}
            onPress={() => setField("status")}
          >
            <ChipRow
              choices={ISSUE_STATUSES}
              selected={draftStatus}
              display={(option) => t(`kanban.detail.status.${option}`)}
              onPick={(option) => {
                setField("status")
                setDraftStatus(option)
              }}
            />
          </DialogSection>
        )}

        {startable ? (
          <box gap={0} flexShrink={0}>
            <DialogSection label={t("kanban.detail.engine")} focused={field === "engine"} hint="←/→">
              <ChipRow
                choices={props.engines}
                selected={vendor}
                display={props.engineLabel}
                paddingBottom={1}
                onPick={(engine) => {
                  setField("engine")
                  setVendor(engine)
                }}
              />
            </DialogSection>

            {pins.fields.includes("model") ? (
              <ModelSection
                field={pins.model}
                focused={field === "model"}
                hint="↑/↓"
                onFocus={() => setField("model")}
                onSubmit={commit}
              />
            ) : null}
            <box paddingBottom={1}>
              <EffortSection
                choices={pins.choices}
                effort={pins.effort}
                focused={field === "effort"}
                onPick={pins.setEffort}
                onFocus={() => setField("effort")}
              />
            </box>

            <DialogSection
              label={t("kanban.detail.workspace")}
              focused={field === "workspace"}
              hint="↑/↓"
              paddingBottom={1}
            >
              <DialogField focused={field === "workspace"}>
                {ISSUE_CHAT_PLACEMENTS.map((option) => {
                  const active = option === placement
                  return (
                    <text
                      key={option}
                      fg={active ? theme.primary : theme.textMuted}
                      attributes={active ? TextAttributes.BOLD : undefined}
                      onMouseUp={() => {
                        setField("workspace")
                        setPlacement(option)
                      }}
                    >
                      {active ? "▸ " : "  "}
                      {t(`kanban.detail.placement.${option}`)}
                    </text>
                  )
                })}
              </DialogField>
            </DialogSection>

            <DialogSection label={t("kanban.detail.jumpLabel")} focused={field === "jump"} hint="←/→" paddingBottom={1}>
              <ChipRow
                choices={["stay", "follow"] as const}
                selected={jump ? "follow" : "stay"}
                display={(option) => t(option === "follow" ? "kanban.detail.jump.follow" : "kanban.detail.jump.stay")}
                onPick={(option) => {
                  setField("jump")
                  setJump(option === "follow")
                }}
              />
            </DialogSection>
          </box>
        ) : linkedTaskId ? (
          <box gap={1} flexShrink={0}>
            <DialogSection label={t("kanban.detail.sessionLabel")} focused={field === "open" || field === "unlink"}>
              <box flexDirection="row" gap={1}>
                <ChipButton
                  label={t("kanban.detail.openAction")}
                  selected={field === "open"}
                  tone="text"
                  onPress={() => {
                    setField("open")
                    commit()
                  }}
                />
                <ChipButton
                  label={t("kanban.detail.unlinkAction")}
                  selected={field === "unlink"}
                  onPress={() => {
                    setField("unlink")
                    unlink()
                  }}
                />
              </box>
            </DialogSection>
            <IssueEventsSection taskId={linkedTaskId} orchestrator={props.orchestrator ?? null} />
          </box>
        ) : null}
      </DialogBody>
      <DialogFooter>
        {t(
          create
            ? "kanban.detail.createLegend"
            : startable
              ? "kanban.detail.startLegend"
              : linkedTaskId
                ? "kanban.detail.openLegend"
                : "kanban.detail.doneNote",
        )}
      </DialogFooter>
    </box>
  )
}

function show(dialog: DialogContext, opts: IssueDetailOptions): Promise<IssueDetailOutcome | undefined> {
  return showDialog<IssueDetailOutcome>(
    dialog,
    (resolve) => (
      <IssueDetailDialogView {...opts} onSubmit={(outcome) => resolve(outcome)} onCancel={() => resolve(undefined)} />
    ),
    { size: "large" },
  )
}

export const IssueDetailDialog = { show }
