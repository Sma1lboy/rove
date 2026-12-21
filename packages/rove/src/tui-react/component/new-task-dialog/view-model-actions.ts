import { protocolSpec } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { appendAttachmentRefs, stagePromptImage } from "@sma1lboy/rove-core/lib/node/attachments.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { DEFAULT_BASE_REF, isPlainFolder, validateRepoPath } from "@sma1lboy/rove-core/worktree/git-snapshot.ts"
import {
  type DialogTab,
  type ExistingIntent,
  type Field,
  type NewTaskInput,
  nextDialogTab,
  nextField,
  prevDialogTab,
} from "../../../tui/component/new-task-dialog/state"
import type { Binding } from "../../lib/keymap"
import type { TierChoice } from "./view-model"

export interface SubmitExistingNewTaskArgs {
  readonly prompt: string
  readonly vendor: VendorId
  readonly attachments: readonly string[]
  readonly modelVisible: boolean
  readonly modelValue: string
  readonly expandedRepo: string
  readonly noFolder: boolean
  readonly intent: ExistingIntent
  readonly canOpenProject: boolean
  readonly baseRef: string
  readonly effort: string
  readonly tier: TierChoice
  readonly extraPicked: readonly string[]
  readonly onSubmit: (v: NewTaskInput) => void
  readonly setSubmitError: (err: string | null) => void
  readonly setField: (f: Field) => void
}

export function submitExistingNewTask(args: SubmitExistingNewTaskArgs): void {
  const firstMessage = appendAttachmentRefs(
    args.prompt.trim(),
    protocolSpec(args.vendor).capabilities?.firstPromptImages
      ? args.attachments.map(stagePromptImage)
      : args.attachments,
  ).trim()
  const model = args.modelVisible ? args.modelValue.trim() : ""
  const r = args.expandedRepo
  const plain = !args.noFolder && r !== "" && isPlainFolder(r)
  if (args.noFolder || plain) {
    args.onSubmit({
      mode: "scratch",
      ...(plain ? { dir: r } : {}),
      vendor: args.vendor,
      ...(firstMessage ? { prompt: firstMessage } : {}),
      ...(model ? { model } : {}),
      ...(args.effort ? { modelEffort: args.effort } : {}),
    })
    return
  }
  if (!r) return
  const reason = validateRepoPath(r)
  if (reason) {
    args.setSubmitError(reason)
    args.setField("repo")
    return
  }
  if (args.intent === "project" && args.canOpenProject) {
    args.onSubmit({ mode: "open", repo: r, vendor: args.vendor })
    return
  }
  const b = args.baseRef.trim() || DEFAULT_BASE_REF
  args.onSubmit({
    repo: r,
    baseRef: b,
    vendor: args.vendor,
    ...(args.effort ? { modelEffort: args.effort } : {}),
    ...(model ? { model } : {}),
    ...(args.tier !== "manual" ? { tier: args.tier } : {}),
    ...(firstMessage ? { prompt: firstMessage } : {}),
    ...(args.extraPicked.length > 0 ? { extraRepos: args.extraPicked } : {}),
  })
}

export function advanceNewTaskField(opts: {
  from: Field
  tab: DialogTab
  toNoFolder: boolean
  intent: ExistingIntent
  canOpenProject: boolean
  focusStops: {
    intentVisible: boolean
    extrasVisible: boolean
    effortVisible: boolean
    modelVisible: boolean
    tierVisible: boolean
  }
}): Field {
  if (opts.toNoFolder && opts.from === "repo") return "confirm"
  const next = nextField(opts.from, opts.tab, opts.focusStops)
  if (opts.tab !== "existing" || opts.intent !== "project" || !opts.canOpenProject) return next
  if (next === "prompt") return nextField("prompt", opts.tab, opts.focusStops)
  return next === "baseRef" ? "confirm" : next
}

export function buildNewTaskBindings(ctx: {
  tab: DialogTab
  field: Field
  repoBrowseEmpty: boolean
  exitBrowse: () => boolean
  stepUpBrowse: () => boolean
  stepIntoBrowse: () => boolean
  onCancel: () => void
  completeFocusedField: () => boolean
  advance: () => void
  switchToTab: (next: DialogTab) => void
  cycleEngine: (dir: 1 | -1) => void
  pasteAttachment: () => void
  popAttachment: () => void
  moveCursor: (delta: 1 | -1) => void
  stepSelector: (dir: 1 | -1) => void
  adoptSelectAll: () => void
  toggleExtraCursor: () => void
}): Binding[] {
  const { tab, field } = ctx
  return [
    {
      key: "escape",
      cmd: () => {
        if (tab === "existing" && field === "repo" && ctx.exitBrowse()) return
        ctx.onCancel()
      },
    },
    { key: "ctrl+c", cmd: () => ctx.onCancel() },
    ...(ctx.repoBrowseEmpty
      ? [
          { key: "h" as const, cmd: () => void ctx.stepUpBrowse() },
          { key: "left" as const, cmd: () => void ctx.stepUpBrowse() },
          { key: "backspace" as const, cmd: () => void ctx.stepUpBrowse() },
          { key: "l" as const, cmd: () => void ctx.stepIntoBrowse() },
          { key: "right" as const, cmd: () => void ctx.stepIntoBrowse() },
        ]
      : []),
    {
      key: "tab",
      cmd: () => {
        if (!ctx.completeFocusedField()) ctx.advance()
      },
    },
    { key: "ctrl+]", cmd: () => ctx.switchToTab(nextDialogTab(tab)) },
    { key: "ctrl+[", cmd: () => ctx.switchToTab(prevDialogTab(tab)) },
    { key: "ctrl+e", cmd: () => ctx.cycleEngine(1) },
    ...(field === "prompt"
      ? [
          { key: "ctrl+v" as const, cmd: ctx.pasteAttachment },
          { key: "ctrl+x" as const, cmd: ctx.popAttachment },
        ]
      : []),
    { key: "up", cmd: () => ctx.moveCursor(-1) },
    { key: "down", cmd: () => ctx.moveCursor(1) },
    ...(field === "tabs" || field === "tier" || field === "engine" || field === "effort" || field === "intent"
      ? [
          { key: "left", cmd: () => ctx.stepSelector(-1) },
          { key: "right", cmd: () => ctx.stepSelector(1) },
          { key: "h", cmd: () => ctx.stepSelector(-1) },
          { key: "l", cmd: () => ctx.stepSelector(1) },
          { key: "return", cmd: () => ctx.advance() },
        ]
      : []),
    ...(tab === "adopt" ? [{ key: "ctrl+a", cmd: ctx.adoptSelectAll }] : []),
    ...(field === "extras" ? [{ key: "return", cmd: ctx.toggleExtraCursor }] : []),
  ]
}
