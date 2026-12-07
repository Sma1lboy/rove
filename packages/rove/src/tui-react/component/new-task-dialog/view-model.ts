import { usePaste } from "@opentui/react"
import { AUTO_ROUTING_TIERS, readAutoRoutingTable } from "@sma1lboy/rove-core/engine/auto-routing.ts"
import { sessionProtocol } from "@sma1lboy/rove-core/engine/engine-presets.ts"
import { listProfilesForVendor } from "@sma1lboy/rove-core/engine/profiles.ts"
import { engineEntry } from "@sma1lboy/rove-core/engine/registry.ts"
import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import {
  appendAttachmentRefs,
  asAttachmentPaths,
  captureClipboardAttachment,
} from "@sma1lboy/rove-core/lib/attachments.ts"
import { type VendorId, nextVendorWithin, prevVendorWithin } from "@sma1lboy/rove-core/types/vendor.ts"
import type { AdoptableWorktree } from "@sma1lboy/rove-core/types/worktree.ts"
import { DEFAULT_BASE_REF, isPlainFolder, validateRepoPath } from "@sma1lboy/rove-core/worktree/git-snapshot.ts"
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
import { useTerminalSize } from "../../lib/use-terminal-size"
import { engineAcceptsModel, useModelField } from "../model-field"
import { resolveInitialVendor, resolveVendorSet } from "./pure"
import { useAdoptState } from "./use-adopt-state"
import { useBranchField } from "./use-branch-field"
import { useCloneState } from "./use-clone-state"
import { useExtraRepos } from "./use-extra-repos"
import { NO_FOLDER, useRepoField } from "./use-repo-field"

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
  focused?: boolean
}

const EMPTY_MAIN_REPOS: ReadonlySet<string> = new Set()

export const TIER_CHOICES = [...AUTO_ROUTING_TIERS, "manual"] as const
export type TierChoice = (typeof TIER_CHOICES)[number]

export function useNewTaskViewModel(props: NewTaskDialogProps) {
  const active = props.focused !== false

  const [tab, setTab] = useState<DialogTab>("existing")
  const vendors = resolveVendorSet(props.availableVendors)
  const [vendor, setVendor] = useState<VendorId>(() =>
    resolveInitialVendor(resolveVendorSet(props.availableVendors), props.defaultVendor),
  )
  const [field, setField] = useState<Field>("prompt")
  const effortLevels = engineEntry(vendor).effortLevels ?? []
  const [effortPick, setEffortPick] = useState("")
  const effort = effortLevels.includes(effortPick) ? effortPick : ""
  const profileNames = useMemo(() => listProfilesForVendor(sessionProtocol(vendor)).map((p) => p.name), [vendor])
  const profileChoices = profileNames.length > 0 ? ["", ...profileNames] : []
  const [profilePick, setProfilePick] = useState("")
  const profile = profileNames.includes(profilePick) ? profilePick : ""
  const tierTable = useMemo(() => readAutoRoutingTable(), [])
  const [tierPick, setTierPick] = useState<TierChoice>("manual")
  const tierApplied = useRef<{ vendor: VendorId; effort: string; model: string } | null>(null)
  const [modelSeed, setModelSeed] = useState<{ vendor: VendorId; model: string; key: number } | null>(null)
  const [intent, setIntent] = useState<ExistingIntent>("task")

  const [submitError, setSubmitError] = useState<string | null>(null)
  const [prompt, setPrompt] = useState("")
  const [attachments, setAttachments] = useState<readonly string[]>([])
  const addAttachments = (paths: readonly string[]) =>
    setAttachments((prev) => [...prev, ...paths.filter((p) => !prev.includes(p))])
  const firstMessage = appendAttachmentRefs(prompt.trim(), attachments).trim()

  usePaste((event: { bytes: Uint8Array; preventDefault: () => void }) => {
    if (!active || field !== "prompt") return
    const paths = asAttachmentPaths(new TextDecoder().decode(event.bytes))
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
    profile: profile || undefined,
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

  function commitExisting(): void {
    const model = modelVisible ? modelField.value.trim() : ""
    const r = expandedRepo
    const plain = !noFolder && r !== "" && isPlainFolder(r)
    if (noFolder || plain) {
      props.onSubmit({
        mode: "scratch",
        ...(plain ? { dir: r } : {}),
        vendor,
        ...(firstMessage ? { prompt: firstMessage } : {}),
        ...(model ? { model } : {}),
        ...(effort ? { modelEffort: effort } : {}),
        ...(profile ? { profile } : {}),
      })
      return
    }
    if (!r) return
    const reason = validateRepoPath(r)
    if (reason) {
      setSubmitError(reason)
      setField("repo")
      return
    }
    if (intent === "project" && canOpenProject) {
      props.onSubmit({ mode: "open", repo: r, vendor })
      return
    }
    const b = branch.baseRef.trim() || DEFAULT_BASE_REF
    props.onSubmit({
      repo: r,
      baseRef: b,
      vendor,
      ...(effort ? { modelEffort: effort } : {}),
      ...(profile ? { profile } : {}),
      ...(model ? { model } : {}),
      ...(tier !== "manual" ? { tier } : {}),
      ...(firstMessage ? { prompt: firstMessage } : {}),
      ...(extras.extraPicked.length > 0 ? { extraRepos: extras.extraPicked } : {}),
    })
  }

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
    setVendor(target.engine)
    setEffortPick(nextEffort)
    setModelSeed((s) => ({ vendor: target.engine, model: nextModel, key: (s?.key ?? 0) + 1 }))
    tierApplied.current = { vendor: target.engine, effort: nextEffort, model: nextModel }
    setTierPick(choice)
    setSubmitError(null)
  }

  function cycleTier(dir: 1 | -1): void {
    const i = TIER_CHOICES.indexOf(tier)
    pickTier(TIER_CHOICES[(i + dir + TIER_CHOICES.length) % TIER_CHOICES.length] ?? "manual")
  }

  function commit(): void {
    if (tab === "clone") {
      void clone.commitClone()
      return
    }
    if (tab === "adopt") {
      adopt.commitAdopt()
      return
    }
    commitExisting()
  }

  function focusStopsFor(forTab: DialogTab) {
    return {
      intentVisible: forTab === "existing" && canOpenProject,
      extrasVisible:
        forTab === "existing" &&
        !noFolder &&
        extras.extraCandidates.length > 0 &&
        !(intent === "project" && canOpenProject),
      effortVisible: effortChoices.length > 0,
      profileVisible: profileChoices.length > 0,
      modelVisible,
      tierVisible: false,
    }
  }

  function advanceField(from: Field, toNoFolder = noFolder): Field {
    if (toNoFolder && from === "repo") return "confirm"
    const next = nextField(from, tab, focusStopsFor(tab))
    if (tab !== "existing" || intent !== "project" || !canOpenProject) return next
    if (next === "prompt") return nextField("prompt", tab, focusStopsFor(tab))
    return next === "baseRef" ? "confirm" : next
  }

  function switchToTab(next: DialogTab): void {
    if (clone.cloneInFlight || next === tab) return
    setTab(next)
    setField(firstFieldFor(next))
    setSubmitError(null)
  }

  function cycleTab(dir: 1 | -1): void {
    if (clone.cloneInFlight) return
    const next = dir === 1 ? nextDialogTab(tab) : prevDialogTab(tab)
    if (next === tab) return
    setTab(next)
    setSubmitError(null)
    setField("tabs")
  }

  function cycleEngine(dir: 1 | -1): void {
    setVendor((v) => (dir === 1 ? nextVendorWithin(vendors, v) : prevVendorWithin(vendors, v)))
  }

  function stepEffort(dir: 1 | -1): void {
    if (effortChoices.length === 0) return
    const i = Math.max(0, effortChoices.indexOf(effort))
    setEffortPick(effortChoices[Math.max(0, Math.min(effortChoices.length - 1, i + dir))] ?? "")
  }

  function stepProfile(dir: 1 | -1): void {
    const i = Math.max(0, profileChoices.indexOf(profile))
    setProfilePick(profileChoices[Math.max(0, Math.min(profileChoices.length - 1, i + dir))] ?? "")
  }

  function completeFocusedField(): boolean {
    if (tab === "existing" && field === "repo") return repoField.completeRepo()
    if (tab === "clone" && field === "cloneParent") return clone.completeCloneParent()
    return false
  }

  function moveCursor(delta: 1 | -1): void {
    if (clone.cloneInFlight) return
    if (field === "model") {
      modelField.moveCursor(delta)
      return
    }
    if (tab === "existing" && field === "extras") {
      extras.moveExtraCursor(delta)
      return
    }
    if (tab === "existing" && field === "repo") {
      repoField.moveRepoCursor(delta)
      return
    }
    if (tab === "existing" && field === "baseRef") {
      branch.moveBranchCursor(delta)
      return
    }
    if (tab === "clone" && field === "cloneParent") {
      clone.moveParentCursor(delta)
      return
    }
    if (tab === "adopt") adopt.moveAdoptCursor(delta)
  }

  function stepSelector(dir: 1 | -1): void {
    if (field === "tabs") cycleTab(dir)
    else if (field === "tier") cycleTier(dir)
    else if (field === "engine") cycleEngine(dir)
    else if (field === "effort") stepEffort(dir)
    else if (field === "profile") stepProfile(dir)
    else setIntent(dir === 1 ? "project" : "task")
  }

  useBindings(() => ({
    enabled: active,
    bindings: [
      {
        key: "escape",
        cmd: () => {
          if (tab === "existing" && field === "repo" && repoField.exitBrowse()) return
          props.onCancel()
        },
      },
      { key: "ctrl+c", cmd: () => props.onCancel() },
      ...(tab === "existing" && field === "repo" && repoField.mode === "folder-browse" && repoField.isSearchEmpty()
        ? [
            { key: "h" as const, cmd: () => void repoField.stepUpBrowse() },
            { key: "left" as const, cmd: () => void repoField.stepUpBrowse() },
            { key: "backspace" as const, cmd: () => void repoField.stepUpBrowse() },
            { key: "l" as const, cmd: () => void repoField.stepIntoBrowse() },
            { key: "right" as const, cmd: () => void repoField.stepIntoBrowse() },
          ]
        : []),
      {
        key: "tab",
        cmd: () => {
          if (!completeFocusedField()) setField(advanceField)
        },
      },
      { key: "ctrl+]", cmd: () => switchToTab(nextDialogTab(tab)) },
      { key: "ctrl+[", cmd: () => switchToTab(prevDialogTab(tab)) },
      { key: "ctrl+e", cmd: () => cycleEngine(1) },
      ...(field === "prompt"
        ? [
            { key: "ctrl+v" as const, cmd: pasteAttachment },
            { key: "ctrl+x" as const, cmd: () => setAttachments((prev) => prev.slice(0, -1)) },
          ]
        : []),
      { key: "up", cmd: () => moveCursor(-1) },
      { key: "down", cmd: () => moveCursor(1) },
      ...(field === "tabs" ||
      field === "tier" ||
      field === "engine" ||
      field === "effort" ||
      field === "profile" ||
      field === "intent"
        ? [
            { key: "left", cmd: () => stepSelector(-1) },
            { key: "right", cmd: () => stepSelector(1) },
            { key: "h", cmd: () => stepSelector(-1) },
            { key: "l", cmd: () => stepSelector(1) },
            { key: "return", cmd: () => setField(advanceField) },
          ]
        : []),
      ...(tab === "adopt" ? [{ key: "ctrl+a", cmd: adopt.adoptSelectAll }] : []),
      ...(field === "extras" ? [{ key: "return", cmd: extras.toggleExtraCursor }] : []),
    ],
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
    profile,
    profileChoices,
    setProfile: setProfilePick,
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
