import { type Dispatch, type SetStateAction, useState } from "react"
import { type EngineSets, setPins } from "../engine-pick/engine-set.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { askForPush } from "../relay/web-push.ts"
import { archiveFlow } from "../sessions/archive/archive-flow.tsx"
import { retryCommandFrom } from "../sessions/retry-seed.ts"
import { rememberPreferredEngine } from "../sessions/task-dialogs.tsx"
import { openCompare } from "../shell/layout.ts"
import { tc } from "../shell/tui-copy.ts"
import { type Attachment, withRefs } from "../transcript/attachments.tsx"
import { type NewSessionStart, finishAction, newSession, toast } from "../ui.ts"
import { showLaunch } from "./launches.tsx"
import type { useLeaveOnOpen, useSessionAttempt } from "./new-session-attempt.ts"
import { keepDraft, keepPlace } from "./new-session-draft.ts"
import {
  AUTO,
  type SandboxProvider,
  cloneForSession,
  remoteProgress,
  spawnInSandbox,
  spawnOnMachine,
  startError,
} from "./new-session-machine.tsx"
import type { ProbeResult } from "./new-session-probes.ts"
import type { RemotePick } from "./new-session-remote.ts"
import { startShell } from "./new-session-shell.ts"
import {
  type SpawnReply,
  partialRoundId,
  spawnArgs,
  startInCheckout,
  startUngrouped,
  startsInPlace,
} from "./new-session.ts"
import { useSlowSetup } from "./preparing-worktree.tsx"
import { formatStartsAt } from "./schedule-start.ts"

export interface SessionSubmitInput {
  readonly model: AppModel
  readonly seed: NewSessionStart
  readonly remote: boolean
  readonly machine: string
  readonly machineName: string
  readonly remotePick: RemotePick | null
  readonly remotePlain: boolean
  readonly remoteBase: string
  readonly remoteInPlace: boolean
  readonly remoteCheckoutPath: string | null
  readonly engineThere: boolean
  readonly sandbox: SandboxProvider | null
  readonly auto: boolean
  readonly primary: string
  readonly sandboxRepo: string
  readonly repos: readonly string[]
  readonly setRepos: Dispatch<SetStateAction<readonly string[]>>
  readonly setSaved: Dispatch<SetStateAction<readonly string[]>>
  readonly toClones: readonly string[]
  readonly setToClones: Dispatch<SetStateAction<readonly string[]>>
  readonly ungrouped: boolean
  readonly bases: Readonly<Record<string, string>>
  readonly branchName: string
  readonly worktree: boolean
  readonly engineId: string
  readonly engineName: string
  readonly sets: EngineSets
  readonly missingEngines?: ReadonlySet<string>
  readonly shellOn: boolean
  readonly pickIds: readonly string[]
  readonly prompt: string
  readonly expandPrompt: (text: string) => string
  readonly readyAttachments: () => Promise<readonly Attachment[]>
  readonly clearAttachments: () => void
  readonly attachmentCount: number
  readonly early: ReturnType<typeof useLeaveOnOpen>
  readonly run: ReturnType<typeof useSessionAttempt>["run"]
  readonly request: ReturnType<typeof useSessionAttempt>["request"]
  readonly setError: (error: string | null) => void
}

export function useSessionSubmit(input: SessionSubmitInput) {
  const [starting, setStarting] = useState(false)
  const slow = useSlowSetup(starting ? "spawn" : null)
  const [progress, setProgress] = useState("")

  const {
    model,
    seed,
    remote,
    machine,
    machineName,
    remotePick,
    remotePlain,
    remoteBase,
    remoteInPlace,
    remoteCheckoutPath,
    engineThere,
    sandbox,
    auto,
    primary,
    sandboxRepo,
    repos,
    setRepos,
    setSaved,
    toClones,
    setToClones,
    ungrouped,
    bases,
    branchName,
    worktree,
    engineId,
    engineName,
    sets,
    missingEngines,
    shellOn,
    pickIds,
    prompt,
    expandPrompt,
    readyAttachments,
    clearAttachments,
    attachmentCount,
    early,
    run,
    request,
    setError,
  } = input

  const pins = setPins(sets.of(engineId))

  const finish = (created?: string, compared?: string, at?: Date) => {
    if (!seed.retryOf) keepPlace(null)
    if (!shellOn) sets.keep(pickIds.length > 1 ? pickIds : [engineId])
    if (!shellOn && !(remote && engineThere) && pickIds.length <= 1) rememberPreferredEngine(model, engineId)
    if (at) toast(t("newSession.laterSet", { time: formatStartsAt(at) }))
    if (early.left() || (seed.retryOf && !finishAction(seed))) return
    if (!seed.retryOf) keepDraft("")
    clearAttachments()
    newSession.set(null)
    if (compared) openCompare(compared)
    else if (created) model.selectWhenListed(created)
    const original = seed.retryOf
    if (original && created)
      toast(t("newSession.retryKept", { title: original.label }), "info", {
        label: tc("tasks", "menu.archive"),
        run: () => void archiveFlow(model, original),
      })
  }

  const startRemote = async () => {
    if (!remotePick) return setError(t("newSession.needRepo"))
    const first = withRefs(expandPrompt(prompt).trim(), await readyAttachments())
    if (!first) return setError(t("newSession.needPrompt"))
    askForPush(model.client)
    const lacks = missingEngines?.has(engineId) && engineName
    if (lacks) return setError(t("newSession.engineMissingOn", { engine: lacks, machine: machineName }))
    setProgress(remoteProgress(remotePick, machineName))
    try {
      const created = await spawnOnMachine(model, request, {
        pick: remotePick,
        machine,
        engine: engineId,
        prompt: first,
        baseRef: remotePlain ? "" : remoteBase,
        ...(remoteInPlace && remoteCheckoutPath !== null ? { checkout: remoteCheckoutPath } : {}),
        engineThere,
        ...pins,
        sentBefore: seed.engineThere === true && seed.machine === machine,
      })
      finish(created)
    } finally {
      setProgress("")
    }
  }

  const submit = async (at?: Date) => {
    if (remote) return startRemote()
    if (!primary && !ungrouped && toClones.length === 0) return setError(t("newSession.needRepo"))
    const text = expandPrompt(prompt)
    const first = withRefs(text.trim(), await readyAttachments())
    if (!first && !shellOn) return setError(t("newSession.needPrompt"))
    askForPush(model.client)
    try {
      const list = [...repos]
      const cloneFirst = shellOn || startsInPlace(worktree, false, repos.length + toClones.length)
      for (const url of cloneFirst && !sandbox ? toClones : []) {
        const path = await cloneForSession(model, url, setProgress)
        setSaved((now) => (now.includes(path) ? now : [...now, path]))
        setRepos((now) => (now.includes(path) ? now : [...now, path]))
        if (!list.includes(path)) list.push(path)
        setToClones((now) => now.slice(1))
      }
      const clones = cloneFirst || sandbox ? [] : toClones
      const fresh = await Promise.all(list.map((path) => model.client.request<ProbeResult>("repo.probe", { path })))
      const bad = fresh.find((res) => !res.ok)
      if (bad) throw new Error(bad.reason ?? bad.repo)
      const plainNow = fresh.some((res) => res.git === false)
      if (plainNow && fresh.length + clones.length > 1) throw new Error(t("newSession.plainMulti"))
      let created: string | undefined
      let compared: string | undefined
      const launched = (id: string) => showLaunch(model.client, id)
      const mark = (id: string) => early.open(id, prompt, first)
      const picked = list.map((path, i) => ({ repo: fresh[i]?.repo ?? path, baseRef: bases[path] ?? "" }))
      const only = (list.length + clones.length === 1 && !worktree) || plainNow
      const checkout = only ? (picked[0]?.repo ?? clones[0] ?? "") : null
      if (!at && !sandbox && !shellOn && clones.length === 0 && (ungrouped || checkout !== null))
        early.hold(checkout ?? undefined, first)
      if (sandbox)
        created = await spawnInSandbox(model, request, sandbox, sandboxRepo, remoteBase, engineId, first, pins)
      else if (shellOn) {
        const place = ungrouped ? null : (checkout ?? { repos: picked, branch: branchName.trim() })
        created = await startShell(request, place, text)
      } else if (ungrouped) created = await startUngrouped(request, engineId, first, pins, mark)
      else if (checkout !== null)
        created = await startInCheckout(request, checkout, engineId, text, first, at, pins, launched, mark)
      else {
        const commandFrom = retryCommandFrom(seed, engineId)
        const alone = list.length === 1 && clones.length === 0
        const place = auto && !at && alone && pickIds.length <= 1 && attachmentCount === 0 && !commandFrom
        if (!at && !clones.length) setStarting(true)
        /* act-ok: 3 start form has busy */
        const res = await request<SpawnReply>("task.spawn", {
          ...spawnArgs({
            repos: picked,
            branch: branchName.trim(),
            engine: engineId,
            commandFrom,
            engines: at ? [] : pickIds,
            prompt: first,
            ...(at ? { at } : {}),
            ...pins,
            pinsOf: Object.fromEntries(pickIds.map((id) => [id, setPins(sets.of(id))])),
            clones,
          }),
          ...(place ? { machine: AUTO } : {}),
        })
        if (res.machine) toast(t("newSession.startedOn", { machine: res.machine }))
        created = res.taskIds[0]
        compared = res.groupId
        if (res.pendingStartId && !at) launched(res.pendingStartId)
      }
      finish(created, compared, at)
    } catch (err) {
      const round = partialRoundId(err)
      if (!round) throw err
      toast(startError(err), "error")
      finish(undefined, round)
    } finally {
      setStarting(false)
      setProgress("")
    }
  }

  return { slow, progress, start: (at?: Date) => run(early.guard(submit), at) }
}
