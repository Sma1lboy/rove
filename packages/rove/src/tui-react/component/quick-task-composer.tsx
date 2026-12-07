/** @jsxImportSource @opentui/react */

import { usePaste } from "@opentui/react"
import { asAttachmentPaths, attachmentLabel, captureClipboardAttachment } from "@sma1lboy/rove-core/lib/attachments.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/task.ts"
import { nextVendorWithin } from "@sma1lboy/rove-core/types/vendor.ts"
import { useState } from "react"
import { isBlankText, stripNewlines } from "../../tui/component/new-task-dialog/state"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import { useBindings } from "../lib/keymap"
import { type DialogContext, showDialog, useDialog, useDialogPaddingX } from "../ui/dialog"
import { ChipRow, DialogField, DialogFooter, DialogHeader, DialogSection } from "../ui/dialog-parts"
import { INPUT_SCROLL } from "../ui/input-scroll"
import { quickTaskBindings } from "./quick-task-bindings"

export interface QuickTaskComposerOptions {
  readonly intent?: string
  readonly repoLabel: string
  readonly engines: readonly VendorId[]
  readonly defaultVendor: VendorId
  readonly defaultBaseRef: string
  readonly engineLabel: (vendor: VendorId) => string
}

export interface QuickTaskResult {
  readonly prompt: string
  readonly vendor: VendorId
  readonly baseRef: string
  readonly attachments: readonly string[]
  readonly attempts: number
  readonly modelEffort?: string
  readonly profile?: string
  readonly model?: string
  readonly tier?: string
  readonly extraRepos?: readonly string[]
}

const ATTEMPT_CHOICES: readonly string[] = ["1", "2", "3", "4", "5"]

type Field = "prompt" | "attempts" | "engine" | "branch"
const FIELDS: readonly Field[] = ["prompt", "attempts", "engine", "branch"]

function QuickTaskComposerView(
  props: QuickTaskComposerOptions & {
    onSubmit: (result: QuickTaskResult) => void
    onCancel: () => void
  },
) {
  const dialog = useDialog()
  const { theme } = useTheme()
  const t = useT()
  const padX = useDialogPaddingX()
  const [field, setField] = useState<Field>("prompt")
  const [prompt, setPrompt] = useState("")
  const [attempts, setAttempts] = useState(1)
  const [vendor, setVendor] = useState<VendorId>(props.defaultVendor)
  const [baseRef, setBaseRef] = useState(props.defaultBaseRef)
  const [attachments, setAttachments] = useState<readonly string[]>([])

  usePaste((event: { bytes: Uint8Array; preventDefault: () => void }) => {
    const paths = asAttachmentPaths(new TextDecoder().decode(event.bytes))
    if (!paths) return
    event.preventDefault()
    setAttachments((prev) => [...prev, ...paths.filter((p) => !prev.includes(p))])
  })

  function pasteAttachment(): void {
    void captureClipboardAttachment().then((path) => {
      if (path) setAttachments((prev) => (prev.includes(path) ? prev : [...prev, path]))
    })
  }

  function cycleField(dir: 1 | -1): void {
    setField((f) => {
      const i = FIELDS.indexOf(f)
      return FIELDS[(i + dir + FIELDS.length) % FIELDS.length] ?? "prompt"
    })
  }
  function stepAttempts(dir: 1 | -1): void {
    setAttempts((n) => Math.min(ATTEMPT_CHOICES.length, Math.max(1, n + dir)))
  }
  function stepEngine(dir: 1 | -1): void {
    const list = props.engines
    if (list.length === 0) return
    if (dir > 0) {
      setVendor((v) => nextVendorWithin(list, v))
      return
    }
    setVendor((v) => {
      const i = Math.max(0, list.indexOf(v))
      return list[(i - 1 + list.length) % list.length] ?? v
    })
  }
  function commit(): void {
    if (isBlankText(prompt)) {
      setField("prompt")
      return
    }
    props.onSubmit({
      prompt: prompt.trim(),
      vendor,
      baseRef: baseRef.trim() || props.defaultBaseRef,
      attachments,
      attempts,
    })
    dialog.clear()
  }

  useBindings(() => ({
    enabled: true,
    bindings: quickTaskBindings(field, {
      cycleField,
      stepAttempts,
      stepEngine,
      commit,
      pasteAttachment,
      removeLastAttachment: () => setAttachments((prev) => prev.slice(0, -1)),
    }),
  }))

  return (
    <box paddingLeft={padX} paddingRight={padX} gap={0}>
      <DialogHeader title={t("quickTask.title", { repoLabel: props.repoLabel })} onClose={() => props.onCancel()} />
      {props.intent ? (
        <text fg={theme.textMuted} wrapMode="word">
          {props.intent}
        </text>
      ) : null}
      <box gap={1} paddingTop={1}>
        <DialogSection
          label={t("quickTask.promptLabel")}
          focused={field === "prompt"}
          onPress={() => setField("prompt")}
        >
          <DialogField focused={field === "prompt"}>
            <input
              {...INPUT_SCROLL}
              value={prompt}
              placeholder={t("quickTask.promptPlaceholder")}
              focused={field === "prompt"}
              onInput={(v: string) => setPrompt(stripNewlines(v))}
              onSubmit={() => commit()}
              onMouseUp={() => setField("prompt")}
            />
          </DialogField>
        </DialogSection>

        {attachments.length > 0 ? (
          <box flexDirection="row" gap={2} flexWrap="wrap">
            {attachments.map((path, i) => (
              <text
                key={path}
                fg={theme.primary}
                wrapMode="none"
                flexShrink={0}
                onMouseUp={() => setAttachments((prev) => prev.filter((p) => p !== path))}
              >
                {attachmentLabel(path, i)}
              </text>
            ))}
          </box>
        ) : null}

        <DialogSection
          label={t("quickTask.attemptsLabel")}
          focused={field === "attempts"}
          hint="←/→"
          onPress={() => setField("attempts")}
        >
          <ChipRow
            choices={ATTEMPT_CHOICES}
            selected={String(attempts)}
            onPick={(v) => {
              setAttempts(Number(v))
              setField("attempts")
            }}
          />
        </DialogSection>

        <DialogSection
          label={t("quickTask.engineLabel")}
          focused={field === "engine"}
          hint="←/→"
          onPress={() => setField("engine")}
        >
          <ChipRow
            choices={props.engines}
            selected={vendor}
            display={(v) => props.engineLabel(v)}
            onPick={(v) => {
              setVendor(v)
              setField("engine")
            }}
          />
        </DialogSection>

        <DialogSection
          label={t("quickTask.branchLabel")}
          focused={field === "branch"}
          onPress={() => setField("branch")}
        >
          <DialogField focused={field === "branch"}>
            <input
              {...INPUT_SCROLL}
              value={baseRef}
              placeholder={props.defaultBaseRef}
              focused={field === "branch"}
              onInput={(v: string) => setBaseRef(stripNewlines(v))}
              onSubmit={() => commit()}
              onMouseUp={() => setField("branch")}
            />
          </DialogField>
        </DialogSection>

        <DialogFooter>{t("quickTask.legend")}</DialogFooter>
      </box>
    </box>
  )
}

function show(dialog: DialogContext, opts: QuickTaskComposerOptions): Promise<QuickTaskResult | undefined> {
  return showDialog<QuickTaskResult>(
    dialog,
    (resolve) => <QuickTaskComposerView {...opts} onSubmit={(r) => resolve(r)} onCancel={() => resolve(undefined)} />,
    { size: "medium" },
  )
}

export const QuickTaskComposer = { show }
