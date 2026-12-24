/** @jsxImportSource @opentui/react */

import type { TextareaRenderable } from "@opentui/core"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import type { ChatForkPlan } from "@sma1lboy/rove-core/engine/session/session-handoff-plan.ts"
import { userFacingErrorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { ALL_VENDORS, type VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { useEffect, useRef, useState } from "react"
import { useT } from "../i18n"
import { useBindings } from "../lib/keymap"
import { type DialogContext, showDialog } from "../ui/dialog"
import { ChipRow } from "../ui/dialog-parts"
import type { HandoffDraft } from "../workspace/handoff/handoff-drafts"
import { SessionComposer } from "./session-composer"
import { SessionEngines } from "./session-engines"

interface Options {
  source: string
  draft?: HandoffDraft
  onDraft?: (value: HandoffDraft, edited?: boolean) => void
  leave?: () => void
  defaultVendor: VendorId
  availableVendors: readonly VendorId[]
  destination: "child" | "tab"
  replace: boolean
  plan: (vendor: VendorId) => Promise<ChatForkPlan>
}
type Choice = { vendor: VendorId; plan: Extract<ChatForkPlan, { kind: "fork" | "handoff" }> }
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
  const [editing, setEditing] = useState(false)
  const [result, setResult] = useState<ChatForkPlan | { kind: "error"; message: string }>()
  const editor = useRef<TextareaRenderable | null>(null)
  const { plan, draft, onDraft } = props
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
    setEditing(false)
    if (vendor === pick) return
    setResult(undefined)
    setPick(vendor)
  }
  function cycle(dir: number) {
    choose(vendors[(vendors.indexOf(pick) + dir + vendors.length) % vendors.length]!)
  }
  function submit() {
    if (result?.kind === "fork") props.onSubmit({ vendor: pick, plan: result })
    if (result?.kind === "handoff") {
      const prompt = editor.current?.plainText ?? ""
      if (prompt.trim()) props.onSubmit({ vendor: pick, plan: { kind: "handoff", prompt } })
      else setEditing(true)
    }
  }
  const toggle = () => {
    if (result?.kind === "handoff") setEditing((v) => !v)
  }
  useBindings(() => ({
    bindings: [
      { key: "tab", cmd: toggle },
      { key: "shift+tab", cmd: toggle },
      { key: "ctrl+e", cmd: () => cycle(1) },
      ...(editing
        ? []
        : [
            { key: "left", cmd: () => cycle(-1) },
            { key: "right", cmd: () => cycle(1) },
            { key: "h", cmd: () => cycle(-1) },
            { key: "l", cmd: () => cycle(1) },
            { key: "return", cmd: submit },
          ]),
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
      edit={() => setEditing(true)}
      action={native ? t("quickTask.fork") : handoff ? t("quickTask.send") : undefined}
      submit={submit}
      cancel={props.onCancel}
      legend={
        editing ? t("quickTask.editHint") : handoff ? t("quickTask.handoffHint") : t("terminal.tab.chooseEngineHint")
      }
    >
      <ChipRow choices={vendors} selected={pick} onPick={choose} />
    </SessionComposer>
  )
}

async function show(
  dialog: DialogContext,
  opts: Omit<Options, "availableVendors" | "onDraft" | "leave"> & {
    signal: AbortSignal
    save: (draft: HandoffDraft | undefined) => void
  },
) {
  let current = opts.draft
  let typed = current !== undefined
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
  opts.save(!result && typed && current?.prompt.trim() ? current : undefined)
  return result
}
export const ContinueEngineDialog = { show }
