/** @jsxImportSource @opentui/react */

import type { TextareaRenderable } from "@opentui/core"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import type { ChatForkPlan } from "@sma1lboy/rove-core/engine/session/session-handoff-plan.ts"
import { userFacingErrorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { type EnginePick, getLastEnginePick } from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import { ALL_VENDORS, type VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { useEffect, useRef, useState } from "react"
import { useT } from "../i18n"
import { useBindings } from "../lib/keymap"
import { type DialogContext, showDialog } from "../ui/dialog"
import { ChipButton, ChipRow } from "../ui/dialog-parts"
import type { HandoffDraft } from "../workspace/handoff/handoff-drafts"
import { EffortSection, useEffortText, useEnginePins } from "./engine-pick/engine-pins"
import { ModelSection } from "./model-field"
import { SessionComposer } from "./session-composer"
import { SessionEngines } from "./session-engines"

interface Options {
  source: string
  draft?: HandoffDraft
  onDraft?: (value: HandoffDraft, edited?: boolean) => void
  onPins?: (pins: EnginePick) => void
  leave?: () => void
  defaultVendor: VendorId
  defaultPins?: EnginePick
  availableVendors: readonly VendorId[]
  destination: "child" | "tab"
  replace: boolean
  plan: (vendor: VendorId) => Promise<ChatForkPlan>
}
type Field = "engine" | "text" | "model" | "effort"
type Choice = { vendor: VendorId; pins: EnginePick; plan: Extract<ChatForkPlan, { kind: "fork" | "handoff" }> }
export function ContinueEngineDialogView(
  props: Options & {
    onSubmit: (choice: Choice) => void
    onCancel: () => void
  },
) {
  const t = useT()
  const vendors = props.availableVendors.length ? props.availableVendors : ALL_VENDORS
  const preferred = props.draft?.vendor ?? props.defaultVendor
  const [pick, setPick] = useState(vendors.includes(preferred) ? preferred : vendors[0]!)
  const [wanted, setField] = useState<Field>("engine")
  const pins = useEnginePins(pick, (of) => {
    if (props.draft?.vendor === of && props.draft.pins) return props.draft.pins
    return of === props.defaultVendor && props.defaultPins ? props.defaultPins : getLastEnginePick(of)
  })
  const effortText = useEffortText(pins.choices)
  const [result, setResult] = useState<ChatForkPlan | { kind: "error"; message: string }>()
  const editor = useRef<TextareaRenderable | null>(null)
  const { plan, draft, onDraft, onPins } = props
  const fields: readonly Field[] = ["engine", ...(result?.kind === "handoff" ? ["text" as const] : []), ...pins.fields]
  const field = fields.includes(wanted) ? wanted : "engine"
  const editing = field === "text"
  const { model, modelEffort } = pins.picked()
  useEffect(() => onPins?.({ model, modelEffort }), [onPins, model, modelEffort])
  useEffect(() => {
    let current = true
    void plan(pick).then(
      (value) => {
        if (!current) return
        if (value.kind === "handoff") {
          const prompt = draft?.vendor === pick ? draft.prompt : value.prompt
          onDraft?.({ vendor: pick, prompt })
          setResult({ kind: "handoff", prompt })
        } else setResult(value)
      },
      (error) => {
        if (current) setResult({ kind: "error", message: userFacingErrorMessage(error) })
      },
    )
    return () => {
      current = false
    }
  }, [plan, pick, draft, onDraft])
  function choose(vendor: VendorId) {
    setField("engine")
    if (vendor === pick) return
    setResult(undefined)
    setPick(vendor)
  }
  function cycle(dir: number) {
    choose(vendors[(vendors.indexOf(pick) + dir + vendors.length) % vendors.length]!)
  }
  function submit() {
    const picked = { vendor: pick, pins: pins.picked() }
    if (result?.kind === "fork") props.onSubmit({ ...picked, plan: result })
    if (result?.kind === "handoff") {
      const prompt = editor.current?.plainText ?? ""
      if (prompt.trim()) props.onSubmit({ ...picked, plan: { kind: "handoff", prompt } })
      else setField("text")
    }
  }
  const step = (dir: 1 | -1) => setField(fields[(fields.indexOf(field) + dir + fields.length) % fields.length]!)
  const turn = (dir: 1 | -1) => (field === "effort" ? pins.stepEffort(dir) : cycle(dir))
  useBindings(() => ({
    bindings: [
      { key: "tab", cmd: () => step(1) },
      { key: "shift+tab", cmd: () => step(-1) },
      { key: "ctrl+e", cmd: () => cycle(1) },
      ...(field === "model"
        ? [
            { key: "up", cmd: () => pins.model.moveCursor(-1) },
            { key: "down", cmd: () => pins.model.moveCursor(1) },
          ]
        : []),
      ...(field === "engine" || field === "effort"
        ? [
            { key: "left", cmd: () => turn(-1) },
            { key: "right", cmd: () => turn(1) },
            { key: "h", cmd: () => turn(-1) },
            { key: "l", cmd: () => turn(1) },
            { key: "return", cmd: submit },
          ]
        : []),
    ],
  }))
  const native = result?.kind === "fork"
  const handoff = result?.kind === "handoff"
  const dest = handoff && props.replace ? "replace" : props.destination
  const message = () => {
    switch (result?.kind) {
      case "fork":
        return t("quickTask.native")
      case "handoff":
        return undefined
      case "no-session":
        return t("terminal.tab.nothingToFork")
      case "no-transcript":
        return t("terminal.tab.noTranscriptToHandOff", { engine: result.engine })
      case "error":
        return result.message
      default:
        return t("quickTask.loading")
    }
  }
  const chip = (name: Field, label: string) =>
    fields.includes(name) ? (
      <ChipButton label={label} selected={field === name} tone="text" onPress={() => setField(name)} />
    ) : null
  return (
    <SessionComposer
      title={t("terminal.engineExit.continueIn")}
      source={props.source}
      destination={result ? t(`quickTask.${dest}`, { engine: engineDisplayName(pick) }) : undefined}
      message={message()}
      editor={editor}
      initialPrompt={handoff ? result.prompt : undefined}
      onEdit={(prompt) => onDraft?.({ vendor: pick, prompt }, true)}
      leave={handoff ? props.leave : undefined}
      editing={editing}
      edit={() => setField("text")}
      action={native ? t("quickTask.fork") : handoff ? t("quickTask.send") : undefined}
      submit={submit}
      cancel={props.onCancel}
      legend={
        editing ? t("quickTask.editHint") : handoff ? t("quickTask.handoffHint") : t("terminal.tab.chooseEngineHint")
      }
    >
      <ChipRow choices={vendors} selected={pick} onPick={choose} />
      {field === "model" ? (
        <ModelSection
          field={pins.model}
          focused={true}
          hint="↑/↓"
          onFocus={() => setField("model")}
          onSubmit={submit}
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
      <box flexDirection="row" flexWrap="wrap" columnGap={1}>
        {chip("model", pins.model.value.trim() || t("tasks.engineModel.label").toLowerCase())}
        {chip("effort", pins.effort ? effortText(pins.effort) : t("tasks.changeEngine.effortLabel").toLowerCase())}
      </box>
    </SessionComposer>
  )
}

async function show(
  dialog: DialogContext,
  opts: Omit<Options, "availableVendors" | "onDraft" | "onPins" | "leave"> & {
    signal: AbortSignal
    save: (draft: HandoffDraft | undefined) => void
  },
) {
  let current = opts.draft
  let typed = current !== undefined
  let pins = opts.draft?.pins
  const onPins = (value: EnginePick) => {
    pins = value
  }
  const onDraft = (value: HandoffDraft, edited = false) => {
    if (edited && value.prompt !== current?.prompt) typed = true
    current = value
  }
  const result = await showDialog<Choice>(
    dialog,
    (resolve) => (
      <SessionEngines>
        {(ids) => (
          <ContinueEngineDialogView
            {...opts}
            availableVendors={ids}
            onDraft={onDraft}
            onPins={onPins}
            leave={() => {
              typed = true
              dialog.clear()
            }}
            onSubmit={resolve}
            onCancel={() => resolve(undefined)}
          />
        )}
      </SessionEngines>
    ),
    {
      signal: opts.signal,
      onLeave: () => {
        typed = true
      },
    },
  )
  opts.save(!result && typed && current?.prompt.trim() ? { ...current, pins } : undefined)
  return result
}
export const ContinueEngineDialog = { show }
