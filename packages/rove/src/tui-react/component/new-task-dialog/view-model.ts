import { engineEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { AUTO_ROUTING_TIERS, readAutoRoutingTable } from "@sma1lboy/rove-core/engine/routing/auto-routing.ts"
import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import { asAttachmentPaths, captureClipboardAttachment } from "@sma1lboy/rove-core/lib/node/attachments.ts"
import type { EnginePick } from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import { type VendorId, nextVendorWithin, prevVendorWithin } from "@sma1lboy/rove-core/types/vendor.ts"
import type { AdoptableWorktree } from "@sma1lboy/rove-core/types/worktree.ts"
import { useEffect, useMemo, useRef, useState } from "react"
import {
  type DialogTab,
  type ExistingIntent,
  type Field,
  type NewTaskInput,
  firstFieldFor,
  nextDialogTab,
  nextField,
  offersProjectIntent,
  pickerVisibleRows,
  prevDialogTab,
  stripNewlines,
} from "../../../tui/component/new-task-dialog/state"
import { useBindings } from "../../lib/keymap"
import { usePromptPaste } from "../../lib/use-prompt-paste"
import { useTerminalSize } from "../../lib/use-terminal-size"
import { engineAcceptsModel, useModelField } from "../model-field"
import { resolveInitialVendor, resolveVendorSet } from "./pure"
import { useAdoptState } from "./use-adopt-state"
import { useBranchField } from "./use-branch-field"
import { useCloneState } from "./use-clone-state"
import { useExtraRepos } from "./use-extra-repos"
import { NO_FOLDER, useRepoField } from "./use-repo-field"
import { advanceNewTaskField, buildNewTaskBindings, submitExistingNewTask } from "./view-model-actions"

export type NewTaskDialogProps = {
  onSubmit: (v: NewTaskInput) => void
  onCancel: () => void
  defaultRepo: string
  savedRepos: readonly string[]
  defaultCloneParent?: string
  defaultVendor?: VendorId
  availableVendors?: readonly VendorId[]
  discoverAdoptable?: (repo: string) => Promise<readonly AdoptableWorktree[]>
  mainRepos?: ReadonlySet<string>
  initialBaseRef?: string
  recallPick?: (vendor: VendorId) => EnginePick
  focused?: boolean
}

const EMPTY_MAIN_REPOS: ReadonlySet<string> = new Set()

export const TIER_CHOICES = [...AUTO_ROUTING_TIERS, "manual"] as const
export type TierChoice = (typeof TIER_CHOICES)[number]

export function useNewTaskViewModel(props: NewTaskDialogProps) {
  const active = props.focused !== false

  const [tab, setTab] = useState<DialogTab>("existing")
  const vendors = resolveVendorSet(props.availableVendors)
  const [vendor, setVendorState] = useState<VendorId>(() =>
    resolveInitialVendor(resolveVendorSet(props.availableVendors), props.defaultVendor),
  )
  const recall = (v: VendorId): EnginePick => props.recallPick?.(v) ?? {}
  const [field, setField] = useState<Field>("prompt")
  const effortLevels = engineEntry(vendor).effortLevels ?? []
  const [effortPick, setEffortPick] = useState(() => recall(vendor).modelEffort ?? "")
  const effort = effortLevels.includes(effortPick) ? effortPick : ""
  const tierTable = useMemo(() => readAutoRoutingTable(), [])
  const [tierPick, setTierPick] = useState<TierChoice>("manual")
  const tierApplied = useRef<{ vendor: VendorId; effort: string; model: string } | null>(null)
  const [modelSeed, setModelSeed] = useState<{ vendor: VendorId; model: string; key: number } | null>(() => {
    const model = recall(vendor).model
    return model ? { vendor, model, key: 0 } : null
  })

  function applyPick(next: VendorId, pick: EnginePick): void {
    setVendorState(next)
    setEffortPick(pick.modelEffort ?? "")
    setModelSeed((s) => ({ vendor: next, model: pick.model ?? "", key: (s?.key ?? 0) + 1 }))
  }

  function setVendor(next: VendorId): void {
    if (next !== vendor) applyPick(next, recall(next))
  }
  const [intent, setIntent] = useState<ExistingIntent>("task")

  const [submitError, setSubmitError] = useState<string | null>(null)
  const [prompt, setPrompt] = useState("")
  const [attachments, setAttachments] = useState<readonly string[]>([])
  const addAttachments = (paths: readonly string[]) =>
    setAttachments((prev) => [...prev, ...paths.filter((p) => !prev.includes(p))])

  usePromptPaste(active && field === "prompt", (text, event) => {
    const paths = asAttachmentPaths(text)
    if (!paths) return
    event.preventDefault()
    addAttachments(paths)
  })

  function pasteAttachment(): void {
    void captureClipboardAttachment().then((path) => {
      if (path) addAttachments([path])
    })
  }

  const pickerRows = pickerVisibleRows(useTerminalSize().height)
  const modelField = useModelField({
    vendor,
    pickerRows,
    initial: modelSeed?.model,
    initialVendor: modelSeed?.vendor,
    seedKey: modelSeed?.key,
  })
  const applied = tierApplied.current
  const tier: TierChoice =
    tierPick !== "manual" &&
    applied &&
    applied.vendor === vendor &&
    applied.effort === effort &&
    applied.model === modelField.value.trim()
      ? tierPick
      : "manual"
  const repoField = useRepoField({
    defaultRepo: props.defaultRepo,
    savedRepos: props.savedRepos,
    pickerRows,
    focused: active && tab === "existing" && field === "repo",
    onChanged: () => setIntent("task"),
    onAnswered: (answer) => setField(advanceField("repo", answer.trim() === NO_FOLDER)),
  })
  const expandedRepo = repoField.expandedRepo
  const noFolder = tab === "existing" && repoField.repo.trim() === ""
  const effortChoices = effortLevels.length > 0 ? ["", ...effortLevels] : []
  const modelVisible = engineAcceptsModel(vendor)
  const canOpenProject = offersProjectIntent(expandedRepo, props.mainRepos ?? EMPTY_MAIN_REPOS)
  const branch = useBranchField({
    expandedRepo,
    pickerRows,
    defaultRepo: props.defaultRepo,
    initialBaseRef: props.initialBaseRef,
    onResolved: () => setField("confirm"),
    onPicked: () => setField("confirm"),
  })

  const extras = useExtraRepos({ savedRepos: props.savedRepos, primary: expandedRepo, pickerRows })

  const clone = useCloneState({
    defaultCloneParent: props.defaultCloneParent,
    vendor,
    modelEffort: effort || undefined,
    model: modelVisible ? modelField.value.trim() || undefined : undefined,
    tier: tier !== "manual" ? tier : undefined,
    onSubmit: props.onSubmit,
    setField,
    setSubmitError,
  })
  const adopt = useAdoptState({
    active: tab === "adopt",
    expandedRepo,
    vendor,
    discoverAdoptable: props.discoverAdoptable,
    onSubmit: props.onSubmit,
    setSubmitError,
  })

  // biome-ignore lint/correctness/useExhaustiveDependencies: the inputs are the invalidation keys — any edit clears the inline error.
  useEffect(() => {
    setSubmitError(null)
  }, [repoField.repo, clone.cloneUrl, clone.cloneParent, clone.cloneFolder, adopt.adoptFilter])

  const commitExisting = (): void =>
    submitExistingNewTask({
      prompt,
      vendor,
      attachments,
      modelVisible,
      modelValue: modelField.value,
      expandedRepo,
      noFolder,
      intent,
      canOpenProject,
      baseRef: branch.baseRef,
      effort,
      tier,
      extraPicked: extras.extraPicked,
      onSubmit: props.onSubmit,
      setSubmitError,
      setField,
    })

  function pickTier(choice: TierChoice): void {
    if (choice === "manual") {
      setTierPick("manual")
      return
    }
    const target = tierTable?.[choice]
    if (!target) return
    if (!vendors.includes(target.engine)) {
      setSubmitError(t("newTask.error.tierUnavailable", { tier: t(`tasks.tier.${choice}`), engine: target.engine }))
      return
    }
    const nextEffort = target.effort ?? ""
    const nextModel = target.model ?? ""
    applyPick(target.engine, { model: nextModel, modelEffort: nextEffort })
    tierApplied.current = { vendor: target.engine, effort: nextEffort, model: nextModel }
    setTierPick(choice)
    setSubmitError(null)
  }

  function commit(): void {
    if (tab === "clone") void clone.commitClone()
    else if (tab === "adopt") adopt.commitAdopt()
    else commitExisting()
  }

  const focusStopsFor = (forTab: DialogTab) => ({
    intentVisible: forTab === "existing" && canOpenProject,
    extrasVisible:
      forTab === "existing" &&
      !noFolder &&
      extras.extraCandidates.length > 0 &&
      !(intent === "project" && canOpenProject),
    effortVisible: effortChoices.length > 0,
    modelVisible,
    tierVisible: false,
  })

  const advanceField = (from: Field, toNoFolder = noFolder): Field =>
    advanceNewTaskField({ from, tab, toNoFolder, intent, canOpenProject, focusStops: focusStopsFor(tab) })

  function switchToTab(next: DialogTab): void {
    if (clone.cloneInFlight || next === tab) return
    setTab(next)
    setField(firstFieldFor(next))
    setSubmitError(null)
  }

  const cycleEngine = (dir: 1 | -1): void =>
    setVendor(dir === 1 ? nextVendorWithin(vendors, vendor) : prevVendorWithin(vendors, vendor))

  function moveCursor(delta: 1 | -1): void {
    if (clone.cloneInFlight) return
    if (field === "model") modelField.moveCursor(delta)
    else if (tab === "existing" && field === "extras") extras.moveExtraCursor(delta)
    else if (tab === "existing" && field === "repo") repoField.moveRepoCursor(delta)
    else if (tab === "existing" && field === "baseRef") branch.moveBranchCursor(delta)
    else if (tab === "clone" && field === "cloneParent") clone.moveParentCursor(delta)
    else if (tab === "adopt") adopt.moveAdoptCursor(delta)
  }

  function stepSelector(dir: 1 | -1): void {
    if (field === "tabs") {
      if (clone.cloneInFlight) return
      const next = dir === 1 ? nextDialogTab(tab) : prevDialogTab(tab)
      if (next === tab) return
      setTab(next)
      setSubmitError(null)
      setField("tabs")
    } else if (field === "tier") {
      const i = TIER_CHOICES.indexOf(tier)
      pickTier(TIER_CHOICES[(i + dir + TIER_CHOICES.length) % TIER_CHOICES.length] ?? "manual")
    } else if (field === "engine") cycleEngine(dir)
    else if (field === "effort") {
      if (effortChoices.length === 0) return
      const i = Math.max(0, effortChoices.indexOf(effort))
      setEffortPick(effortChoices[Math.max(0, Math.min(effortChoices.length - 1, i + dir))] ?? "")
    } else setIntent(dir === 1 ? "project" : "task")
  }

  useBindings(() => ({
    enabled: active,
    bindings: buildNewTaskBindings({
      tab,
      field,
      repoBrowseEmpty:
        tab === "existing" && field === "repo" && repoField.mode === "folder-browse" && repoField.isSearchEmpty(),
      exitBrowse: repoField.exitBrowse,
      stepUpBrowse: repoField.stepUpBrowse,
      stepIntoBrowse: repoField.stepIntoBrowse,
      onCancel: props.onCancel,
      completeFocusedField: () =>
        tab === "existing" && field === "repo"
          ? repoField.completeRepo()
          : tab === "clone" && field === "cloneParent"
            ? clone.completeCloneParent()
            : false,
      advance: () => setField(advanceField),
      switchToTab,
      cycleEngine,
      pasteAttachment,
      popAttachment: () => setAttachments((prev) => prev.slice(0, -1)),
      moveCursor,
      stepSelector,
      adoptSelectAll: adopt.adoptSelectAll,
      toggleExtraCursor: extras.toggleExtraCursor,
    }),
  }))

  useBindings(() => ({
    enabled: active && field === "confirm" && !clone.cloneInFlight,
    bindings: [{ key: "return", cmd: () => commit() }],
  }))

  return {
    ...clone,
    ...adopt,
    ...branch,
    ...extras,
    ...repoField,
    defaultRepo: props.defaultRepo,
    tab,
    vendors,
    vendor,
    setVendor,
    effort,
    effortChoices,
    setEffort: setEffortPick,
    prompt,
    setPrompt: (v: string) => setPrompt(stripNewlines(v)),
    attachments,
    removeAttachment: (path: string) => setAttachments((prev) => prev.filter((p) => p !== path)),
    modelVisible,
    modelField,
    tierVisible: tierTable !== null,
    tier,
    pickTier,
    field: active ? field : undefined,
    setField,
    advanceFrom: (from: Field) => setField(advanceField(from)),
    advanceFieldFor: (from: Field, forTab: DialogTab = tab) => nextField(from, forTab, focusStopsFor(forTab)),
    noFolder,
    intent,
    setIntent,
    canOpenProject,
    submitError,
    switchToTab,
    commit,
    commitExisting,
  }
}

export type NewTaskVm = ReturnType<typeof useNewTaskViewModel>
