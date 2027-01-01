import { type Dispatch, type SetStateAction, useState } from "react"
import { type EngineSets, setPins } from "../engine-pick/engine-set.ts"
import { t } from "../i18n/index.ts"
import { lastReply } from "../lib/remembered.ts"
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
import type { useSessionAttempt } from "./new-session-attempt.ts"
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
import { isAbsolutePath } from "./new-task-paths.ts"
import { formatStartsAt } from "./schedule-start.ts"
import { type StartRowsInput, startRows } from "./start/start-rows.ts"
import { arriveStart, beginStart, dropStart, editStart, failStart, settleStart } from "./start/start-session.ts"
import { type Start, asStart } from "./start/starting.ts"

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
  readonly engines: StartRowsInput["engines"]
  readonly sets: EngineSets
  readonly missingEngines?: ReadonlySet<string>
  readonly shellOn: boolean
  readonly pickIds: readonly string[]
  readonly prompt: string
  readonly expandPrompt: (text: string) => string
  readonly readyAttachments: () => Promise<readonly Attachment[]>
  readonly clearAttachments: () => void
  readonly attachmentCount: number
  readonly run: ReturnType<typeof useSessionAttempt>["run"]
  readonly request: ReturnType<typeof useSessionAttempt>["request"]
  readonly setError: (error: string | null) => void
}

type Ask = <T>(op: string, args?: Record<string, unknown>) => Promise<T>

interface Started {
  readonly ids: readonly (string | undefined)[]
  readonly groupId?: string
  readonly machine?: string
}

const homeOf = (model: AppModel): string => lastReply<{ home: string }>(model, "fs.subdirs", { path: "~/" })?.home ?? ""

export function useSessionSubmit(input: SessionSubmitInput) {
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
    engines,
    sets,
    missingEngines,
    shellOn,
    pickIds,
    prompt,
    expandPrompt,
    readyAttachments,
    clearAttachments,
    attachmentCount,
    run,
    request,
    setError,
  } = input

  const pins = setPins(sets.of(engineId))

  const remember = () => {
    if (!seed.retryOf) keepPlace(null)
    if (shellOn) return
    sets.keep(pickIds.length > 1 ? pickIds : [engineId])
    if (!(remote && engineThere) && pickIds.length <= 1) rememberPreferredEngine(model, engineId)
  }

  const close = (): boolean => {
    if (seed.retryOf && !finishAction(seed)) return false
    if (!seed.retryOf) keepDraft("")
    clearAttachments()
    newSession.set(null)
    return true
  }

  const offerArchive = () => {
    const original = seed.retryOf
    if (original)
      toast(t("newSession.retryKept", { title: original.label }), "info", {
        label: tc("tasks", "menu.archive"),
        run: () => void archiveFlow(model, original),
      })
  }

  const finish = (created?: string, compared?: string, at?: Date) => {
    remember()
    if (at) toast(t("newSession.laterSet", { time: formatStartsAt(at) }))
    if (!close()) return
    if (compared) openCompare(compared)
    else if (created) model.selectWhenListed(created)
    if (created) offerArchive()
  }

  const goTo = async (
    where: Omit<StartRowsInput, "engines" | "words" | "after">,
    words: string,
    spawn: (ids: string, request: Ask) => Promise<Started>,
  ) => {
    const picked = pickIds.length > 1 ? pickIds : [engineId]
    const rows = startRows({
      ...where,
      words,
      engines: picked.map((id) => engines.find((engine) => engine.id === id) ?? { id, name: id }),
      after: [...(model.tasks.get()?.tasks ?? []), ...model.remote.get()],
    })
    const ids = rows.map((row) => row.id)
    const [first] = ids as [string]
    const ask: Ask = (op, args) => asStart(() => model.client.request(op, args))
    const attempt = async () => {
      try {
        const made = await spawn(ids.join(","), ask)
        await Promise.all(ids.map((id, i) => arriveStart(model, id, made.ids[i] ?? id)))
        if (made.groupId && made.groupId !== first) openCompare(made.groupId)
        if (made.machine) toast(t("newSession.startedOn", { machine: made.machine }))
        offerArchive()
      } catch (err) {
        if (ids.length === 1) return failStart(model, first, err)
        const round = partialRoundId(err)
        toast(startError(err), "error")
        if (!round) return editRound()
        for (const id of ids) model.serves(id) ? settleStart(model, id) : dropStart(model, id)
        openCompare(round)
      }
    }
    const editRound = () => {
      for (const id of ids.slice(1)) dropStart(model, id)
      editStart(model, first)
    }
    const start = (row: Start["row"]): Start => ({
      row,
      words,
      at: Date.now(),
      back: seed.retryOf
        ? seed
        : remote
          ? {
              machine,
              ...(remotePick ? { repo: remotePick.ref } : {}),
              ...(remoteBase ? { baseBranch: remoteBase } : {}),
              ...(engineThere ? { engineThere: true as const } : {}),
            }
          : ungrouped
            ? { ungrouped: true }
            : {},
      place: remote || ungrouped ? null : { repos, clones: toClones, bases },
    })
    remember()
    if (!close()) return
    for (const row of rows) beginStart(model, start(row), ids.length === 1 ? attempt : undefined)
    if (ids.length > 1) openCompare(first)
    else model.select(first)
    void attempt()
  }

  const startRemote = async () => {
    if (!remotePick) return setError(t("newSession.needRepo"))
    const first = withRefs(expandPrompt(prompt).trim(), await readyAttachments())
    if (!first) return setError(t("newSession.needPrompt"))
    askForPush(model.client)
    const lacks = missingEngines?.has(engineId) && engineName
    if (lacks) return setError(t("newSession.engineMissingOn", { engine: lacks, machine: machineName }))
    const spawn = (ask: Ask, ids?: string) =>
      spawnOnMachine(model, ask, {
        pick: remotePick,
        machine,
        engine: engineId,
        prompt: first,
        baseRef: remotePlain ? "" : remoteBase,
        ...(remoteInPlace && remoteCheckoutPath !== null ? { checkout: remoteCheckoutPath } : {}),
        engineThere,
        ...pins,
        sentBefore: seed.engineThere === true && seed.machine === machine,
        ...(ids && !engineThere ? { ids } : {}),
      })
    if (!remotePick.clone && engineId) {
      const place = engineThere ? { machine: { id: machine, label: machineName } } : { workspaceOn: machineName }
      const repoId = isAbsolutePath(remotePick.ref) ? {} : { repoId: remotePick.ref }
      const where = { kind: "dir" as const, repo: remoteCheckoutPath ?? remotePick.ref, ...repoId, ...place }
      return goTo({ ...where, ...pins }, first, async (ids, ask) => ({ ids: [await spawn(ask, ids)] }))
    }
    setProgress(remoteProgress(remotePick, machineName))
    try {
      finish(await spawn(request))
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
    const create = async (list: readonly string[], clones: readonly string[], ask: Ask, ids?: string) => {
      const fresh = await Promise.all(list.map((path) => model.client.request<ProbeResult>("repo.probe", { path })))
      const bad = fresh.find((res) => !res.ok)
      if (bad) throw new Error(bad.reason ?? bad.repo)
      const plainNow = fresh.some((res) => res.git === false)
      if (plainNow && fresh.length + clones.length > 1) throw new Error(t("newSession.plainMulti"))
      const launched = (id: string) => showLaunch(model.client, id)
      const picked = list.map((path, i) => ({ repo: fresh[i]?.repo ?? path, baseRef: bases[path] ?? "" }))
      const only = (list.length + clones.length === 1 && !worktree) || plainNow
      const checkout = only ? (picked[0]?.repo ?? clones[0] ?? "") : null
      if (sandbox)
        return { ids: [await spawnInSandbox(model, ask, sandbox, sandboxRepo, remoteBase, engineId, first, pins)] }
      if (shellOn) {
        const place = ungrouped ? null : (checkout ?? { repos: picked, branch: branchName.trim() })
        return { ids: [await startShell(ask, place, text)] }
      }
      if (ungrouped) return { ids: [await startUngrouped(ask, engineId, first, pins, ids)] }
      if (checkout !== null)
        return { ids: [await startInCheckout(ask, checkout, engineId, text, first, at, pins, launched, ids)] }
      const commandFrom = retryCommandFrom(seed, engineId)
      const alone = list.length === 1 && clones.length === 0
      const place = auto && !at && alone && pickIds.length <= 1 && attachmentCount === 0 && !commandFrom
      /* act-ok: 2 the session's chat shows the sent message */
      const res = await ask<SpawnReply>("task.spawn", {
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
          ...(ids ? { ids } : {}),
        }),
        ...(place ? { machine: AUTO } : {}),
      })
      if (res.pendingStartId && !at) launched(res.pendingStartId)
      return { ids: res.taskIds, groupId: res.groupId, machine: res.machine }
    }
    if (!at && !sandbox && !shellOn && engineId && toClones.length === 0) {
      const known = repos.map((path) => lastReply<ProbeResult>(model, "repo.probe", { path }))
      const plain = known.some((res) => res?.git === false)
      const where: Omit<StartRowsInput, "engines" | "words" | "after"> = ungrouped
        ? { kind: "dir", repo: homeOf(model), noProject: true }
        : { kind: startsInPlace(worktree, plain, repos.length) ? "dir" : "task", repo: known[0]?.repo ?? primary }
      const extra = repos.length > 1 ? { extraRepoCount: repos.length - 1 } : {}
      return goTo({ ...where, ...extra, ...pins }, first, (ids, ask) => create(repos, [], ask, ids))
    }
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
      const made: Started = await create(list, cloneFirst || sandbox ? [] : toClones, request)
      if (made.machine) toast(t("newSession.startedOn", { machine: made.machine }))
      finish(made.ids[0], made.groupId, at)
    } catch (err) {
      const round = partialRoundId(err)
      if (!round) throw err
      toast(startError(err), "error")
      finish(undefined, round)
    } finally {
      setProgress("")
    }
  }

  return { progress, start: (at?: Date) => run(submit, at) }
}
