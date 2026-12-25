/** @jsxImportSource @opentui/react */

import type { TextareaRenderable } from "@opentui/core"
import {
  asAttachmentPaths,
  attachmentLabel,
  captureClipboardAttachment,
} from "@sma1lboy/rove-core/lib/node/attachments.ts"
import { type EnginePick, getLastEnginePick } from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/task.ts"
import { nextVendorWithin } from "@sma1lboy/rove-core/types/vendor.ts"
import { useRef, useState } from "react"
import { isBlankText, stripNewlines } from "../../tui/component/new-task-dialog/state"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import { useBindings } from "../lib/keymap"
import { useFormDraft } from "../lib/use-form-draft"
import { usePromptPaste } from "../lib/use-prompt-paste"
import { type DialogContext, showDialog } from "../ui/dialog"
import { ChipButton, ChipRow, DialogField, DialogSection } from "../ui/dialog-parts"
import { INPUT_SCROLL } from "../ui/input-scroll"
import { EffortSection, useEffortText, useEnginePins } from "./engine-pick/engine-pins"
import { ModelSection } from "./model-field"
import { type QuickTaskField, quickTaskBindings } from "./quick-task-bindings"
import { SessionComposer } from "./session-composer"
import { SessionEngines } from "./session-engines"

export interface QuickTaskComposerOptions {
  readonly fork?: { source: string; signal: AbortSignal }
  readonly intent?: string
  readonly draftKey: string
  readonly repoLabel: string
  readonly engines: readonly VendorId[]
  readonly defaultVendor: VendorId
  readonly defaultPins?: EnginePick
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
  readonly model?: string
  readonly extraRepos?: readonly string[]
  readonly sent?: () => void
}

const ATTEMPT_CHOICES: readonly string[] = ["1", "2", "3", "4", "5"]

function QuickTaskComposerView(
  props: QuickTaskComposerOptions & {
    onSubmit: (result: QuickTaskResult) => void
    onCancel: () => void
  },
) {
  const { theme } = useTheme()
  const t = useT()

  const [wanted, setField] = useState<QuickTaskField>("prompt")
  const editor = useRef<TextareaRenderable | null>(null)
  const [attempts, setAttempts] = useState(1)
  const [vendor, setVendor] = useState<VendorId>(props.defaultVendor)
  const pins = useEnginePins(vendor, (of) =>
    of === props.defaultVendor && props.defaultPins ? props.defaultPins : getLastEnginePick(of),
  )
  const effortText = useEffortText(pins.choices)
  const fields: readonly QuickTaskField[] = ["prompt", "attempts", "engine", ...pins.fields, "branch"]
  const field = fields.includes(wanted) ? wanted : "engine"
  const form = useFormDraft(props.draftKey, { prompt: "", baseRef: props.defaultBaseRef })
  const { baseRef } = form.now
  const [attachments, setAttachments] = useState<readonly string[]>([])

  usePromptPaste(true, (text, event) => {
    const paths = asAttachmentPaths(text)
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
    setField(fields[(fields.indexOf(field) + dir + fields.length) % fields.length] ?? "prompt")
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
    const prompt = editor.current?.plainText ?? ""
    if (isBlankText(prompt)) {
      setField("prompt")
      return
    }
    props.onSubmit({
      prompt: prompt.trim(),
      vendor,
      ...pins.picked(),
      baseRef: baseRef.trim() || props.defaultBaseRef,
      attachments,
      attempts,
      sent: form.sent(),
    })
  }

  useBindings(() => ({
    enabled: true,
    bindings: quickTaskBindings(field, {
      cycleField,
      stepAttempts,
      stepEngine,
      stepEffort: pins.stepEffort,
      moveModel: pins.model.moveCursor,
      commit,
      pasteAttachment,
      removeLastAttachment: () => setAttachments((prev) => prev.slice(0, -1)),
    }),
  }))

  const chip = (name: QuickTaskField, label: string) => (
    <ChipButton label={label} selected={field === name} tone="text" onPress={() => setField(name)} />
  )
  return (
    <SessionComposer
      title={props.fork ? t("quickTask.fork") : t("quickTask.title", { repoLabel: props.repoLabel })}
      source={props.fork?.source}
      destination={
        props.fork
          ? t("quickTask.newWorktree", {
              target: `${props.repoLabel} · ${baseRef.trim() || props.defaultBaseRef} · ${props.engineLabel(vendor)}`,
            })
          : props.intent
      }
      editor={editor}
      initialPrompt={form.opened.prompt}
      onEdit={(prompt) => form.patch({ prompt })}
      editing={field === "prompt"}
      edit={() => setField("prompt")}
      action={props.fork ? t("quickTask.fork") : t("newTask.button.create")}
      submit={commit}
      cancel={props.onCancel}
      legend={t("quickTask.legend")}
      attachments={
        attachments.length > 0 ? (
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
        ) : null
      }
    >
      {field === "attempts" ? (
        <DialogSection
          label={t("quickTask.attemptsLabel")}
          focused={true}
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
      ) : null}

      {field === "engine" ? (
        <DialogSection label={t("quickTask.engineLabel")} focused={true} hint="←/→" onPress={() => setField("engine")}>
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
      ) : null}

      {field === "model" ? (
        <ModelSection
          field={pins.model}
          focused={true}
          hint="↑/↓"
          onFocus={() => setField("model")}
          onSubmit={commit}
        />
      ) : null}

      {field === (pins.choices.length > 0 ? "effort" : "engine") ? (
        <EffortSection
          choices={pins.choices}
          effort={pins.effort}
          focused={true}
          onPick={pins.setEffort}
          onFocus={() => setField("effort")}
        />
      ) : null}

      {field === "branch" ? (
        <DialogSection label={t("quickTask.branchLabel")} focused={true} onPress={() => setField("branch")}>
          <DialogField focused={true}>
            <input
              {...INPUT_SCROLL}
              value={baseRef}
              placeholder={props.defaultBaseRef}
              focused={true}
              onInput={(v: string) => form.patch({ baseRef: stripNewlines(v) })}
              onSubmit={() => commit()}
              onMouseUp={() => setField("branch")}
            />
          </DialogField>
        </DialogSection>
      ) : null}

      <box flexDirection="row" flexWrap="wrap" columnGap={1}>
        {chip("branch", baseRef || props.defaultBaseRef)}
        {chip("attempts", `${t("quickTask.attemptsLabel")} ${attempts}`)}
        {chip("engine", props.engineLabel(vendor))}
        {pins.fields.includes("model")
          ? chip("model", pins.model.value.trim() || t("tasks.engineModel.label").toLowerCase())
          : null}
        {pins.fields.includes("effort")
          ? chip("effort", pins.effort ? effortText(pins.effort) : t("tasks.changeEngine.effortLabel").toLowerCase())
          : null}
      </box>
    </SessionComposer>
  )
}

function show(dialog: DialogContext, opts: QuickTaskComposerOptions) {
  return showDialog<QuickTaskResult>(
    dialog,
    (resolve) => {
      const cancel = () => resolve(undefined)
      const view = (ids: readonly VendorId[]) => (
        <QuickTaskComposerView
          {...opts}
          engines={ids.length ? ids : opts.engines}
          onSubmit={resolve}
          onCancel={cancel}
        />
      )
      return opts.fork ? <SessionEngines>{view}</SessionEngines> : view(opts.engines)
    },
    { signal: opts.fork?.signal },
  )
}
export const QuickTaskComposer = { show }
