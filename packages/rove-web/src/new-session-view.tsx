import { useEffect, useRef, useState } from "react"
import { AttachPicker, AttachmentThumbs, useAttachments, useFileDrop, withRefs } from "./attachments.tsx"
import { CelestialPlate } from "./celestial/plate.tsx"
import { t, useLocale } from "./i18n/index.ts"
import { showLaunch } from "./launches.tsx"
import { openCompare } from "./layout.ts"
import { useLinkBadges } from "./link-badges.tsx"
import { openMachines } from "./machines-dialog.tsx"
import type { AppModel } from "./model.ts"
import { BranchChips } from "./new-session-branch.tsx"
import { ATTACHMENTS_KEY, WORKTREE_KEY, keepDraft, promptDraft } from "./new-session-draft.ts"
import { EngineChip, ModelChip, ProfileChip, useEnginePicks } from "./new-session-engines.tsx"
import { FolderIcon } from "./new-session-icons.tsx"
import {
  AUTO,
  ComposerNote,
  MachineChip,
  remoteEmpty,
  spawnInSandbox,
  spawnOnMachine,
  startError,
  useRemotePlain,
  useRemoteTarget,
} from "./new-session-machine.tsx"
import { ChipPopover } from "./new-session-menus.tsx"
import { ComposerMore } from "./new-session-more.tsx"
import { useRepoProbes } from "./new-session-probes.ts"
import type { ProbeResult } from "./new-session-probes.ts"
import { cloneLabel, remoteCheckout, remoteRef } from "./new-session-remote.ts"
import { RepoMenu } from "./new-session-repo-menu.tsx"
import { startShell, useShellPick } from "./new-session-shell.ts"
import {
  REPO_CAP,
  type SpawnReply,
  modelChoices,
  partialRoundId,
  repoChipLabel,
  spawnArgs,
  startInCheckout,
  startUngrouped,
  toggleRepo,
} from "./new-session.ts"
import { usePromptField } from "./prompt-field.ts"
import { lastReply, requestRemembered } from "./remembered.ts"
import { retryCommandFrom, seededBases, seededRepos } from "./retry-seed.ts"
import { offerArchiveOriginal } from "./retry.tsx"
import { formatStartsAt } from "./schedule-start.ts"
import { useStore } from "./store.ts"
import { rememberPreferredEngine, useEngineChoice } from "./task-dialogs.tsx"
import { type NewSessionStart, newSession, startNewTask, startNewUngrouped, toast } from "./ui.ts"
import * as C from "./ui/composer.ts"
import { useGrow } from "./ui/grow.ts"
import { FIELD } from "./ui/link-badge.ts"
import {
  CardMicFace,
  CardTake,
  ClipGlyph,
  DropHint,
  SendButton,
  composerAttach,
  composerHold,
} from "./ui/term-composer.tsx"
import { useTightBar } from "./ui/tight-bar.ts"
import { CtrlDictation } from "./voice/ctrl-dictation.tsx"
import { DictationButton, talksFirst, useVoiceHosted } from "./voice/dictation-button.tsx"
import { voiceTouch } from "./voice/this-browser.ts"

export { startNewTask, startNewUngrouped }

export function NewSessionView({ model, seed }: { model: AppModel; seed: NewSessionStart }) {
  useLocale()
  const selected = useStore(model.selection).taskId
  const fallback = model.tasks.get()?.tasks.find((task) => task.id === selected)?.repo
  const choice = useEngineChoice(model, seed.engine, undefined, seed)
  const lastSaved = lastReply<{ repos: string[] }>(model, "repos.list")?.repos
  const startOf = (list?: readonly string[]) =>
    seed.ungrouped ? undefined : ((seed.machine ? undefined : seed.repo) ?? fallback ?? list?.[0])
  const [saved, setSaved] = useState<readonly string[]>(lastSaved ?? [])
  const [home, setHome] = useState(() => lastReply<{ home: string }>(model, "fs.subdirs", { path: "~/" })?.home ?? "")
  const [repos, setRepos] = useState<readonly string[]>(() => seededRepos(startOf(lastSaved), seed))
  const probes = useRepoProbes(model, repos)
  const repoTouched = useRef(false)
  const [ungrouped, setUngrouped] = useState(seed.ungrouped === true)
  const [toClones, setToClones] = useState<readonly string[]>([])
  const pickUngrouped = (): void => {
    repoTouched.current = true
    setUngrouped(true)
    setRepos([])
    setToClones([])
  }
  const [bases, setBases] = useState<Readonly<Record<string, string>>>(() => seededBases(startOf(lastSaved), seed))
  const [branchName, setBranchName] = useState("")
  const [repoQuery, setRepoQuery] = useState("")
  const [prompt, setPromptState] = useState(() => {
    if (seed.prompt !== undefined) keepDraft(seed.prompt)
    return promptDraft()
  })
  const setPrompt = (text: string): void => {
    keepDraft(text)
    setPromptState(text)
  }
  const [pickedModel, setPickedModel] = useState("")
  const [pickedProfile, setPickedProfile] = useState("")
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState("")
  const [worktree, setWorktreeState] = useState(() => seed.worktree ?? localStorage.getItem(WORKTREE_KEY) !== "0")
  const setWorktree = (on: boolean): void => {
    localStorage.setItem(WORKTREE_KEY, on ? "1" : "0")
    setWorktreeState(on)
  }
  const [error, setError] = useState<string | null>(null)
  const lastTry = useRef<() => void>(() => {})
  const { attachments, attach, remove, ready, clear } = useAttachments(model, setError, ATTACHMENTS_KEY)
  const area = useRef<HTMLTextAreaElement>(null)
  const grow = useGrow(prompt, area)
  const voiceHosted = useVoiceHosted(model.client)
  const [listening, setListening] = useState(false)

  const talks = voiceTouch() && voiceHosted === true
  const at_ = useRemoteTarget(model, { machine: seed.machine, repo: seed.repo }, choice)
  const { machines, machine, remote, machineName, remoteList, engineThere, shown } = at_
  const { pick: remotePick, setPick: setRemotePick, base: remoteBase, setBase: setRemoteBase } = at_
  const sh = useShellPick(shown, !remote)
  // biome-ignore lint/correctness/useExhaustiveDependencies: machine is the trigger, not read
  useEffect(() => setError(null), [machine])
  const fileDrop = useFileDrop((files) => void attach(files))
  const targets = remote || sh.on ? null : fileDrop
  const engineId = shown.engine

  // biome-ignore lint/correctness/useExhaustiveDependencies: the starting project is read once
  useEffect(() => {
    return model.client.onOpen(() => {
      void Promise.all([
        requestRemembered<{ repos: string[] }>(model, "repos.list"),
        requestRemembered<{ home: string }>(model, "fs.subdirs", { path: "~/" }),
      ])
        .then(([list, fs]) => {
          setSaved(list.repos)
          setHome(fs.home)
          const start = repoTouched.current ? undefined : startOf(list.repos)
          setRepos((now) => (now.length > 0 || !start ? now : seededRepos(start, seed)))
          setBases((now) => ({ ...now, ...seededBases(start, seed) }))
        })
        .catch(() => {})
    })
  }, [model, seed.repo])

  const pickedCount = repos.length + toClones.length
  const plain = repos.some((path) => probes[path]?.git === false)
  const inPlace = !remote && (!worktree || plain) && repos.length === 1 && toClones.length === 0
  const remotePath = remote ? remoteCheckout(remotePick, remoteList.repos) : null
  const remotePlain = useRemotePlain(model, machine, remotePath)
  const remoteCheckoutPath = engineThere ? null : remotePath
  const remoteInPlace = remoteCheckoutPath !== null && !worktree && !remotePlain
  const primary = repos[0] ?? ""
  const sandboxRepo = primary || (toClones[0] ?? "")

  useEffect(() => {
    if (!talksFirst(model.client)) area.current?.focus()
  }, [model.client])

  const compareAvailable = !remote && !ungrouped && !inPlace && !sh.on
  const picks = useEnginePicks(sh.choice, compareAvailable)
  const engineMenu = picks.comparing ? shown : sh.choice
  const bar = useTightBar()
  const engine = choice.engines.find((e) => e.id === engineId)
  const engineName = shown.engines.find((e) => e.id === engineId)?.name ?? engineId
  const models = modelChoices(engine, t("newSession.modelDefault"))
  const modelValue = models.some((m) => m.id === pickedModel) ? pickedModel : ""
  const profiles = remote || at_.sandbox || picks.comparing || sh.on ? [] : (engine?.profiles ?? [])
  const profileValue = profiles.includes(pickedProfile) ? pickedProfile : ""

  const cloneInto = async (url: string): Promise<string> => {
    setProgress(t("newSession.cloning", { source: url }))
    const res = await model.client.request<{ path: string }>("repo.clone", { url }, setProgress)
    setSaved((now) => (now.includes(res.path) ? now : [...now, res.path]))
    setRepos((now) => (now.includes(res.path) ? now : [...now, res.path]))
    return res.path
  }

  const startRemote = async () => {
    if (!remotePick) return setError(t("newSession.needRepo"))
    if (!prompt.trim()) return setError(t("newSession.needPrompt"))
    const lacks = shown.missing?.has(engineId) && engineName
    if (lacks) return setError(t("newSession.engineMissingOn", { engine: lacks, machine: machineName }))
    setBusy(true)
    setProgress(
      remotePick.clone
        ? t("newSession.cloningOn", { source: cloneLabel(remotePick.ref), machine: machineName })
        : t("newSession.startingOn", { machine: machineName }),
    )
    try {
      const created = await spawnOnMachine(model, {
        pick: remotePick,
        machine,
        engine: engineId,
        prompt: badges.expand(prompt).trim(),
        baseRef: remotePlain ? "" : remoteBase,
        ...(remoteInPlace ? { checkout: remoteCheckoutPath } : {}),
        engineThere,
        model: modelValue,
      })
      if (!engineThere) rememberPreferredEngine(model, engineId)
      keepDraft("")
      newSession.set(null)
      if (created) model.selectWhenListed(created)
      if (seed.retryOf && created) offerArchiveOriginal(model, seed.retryOf)
    } catch (err) {
      setError(startError(err))
    } finally {
      setBusy(false)
      setProgress("")
    }
  }

  const start = async (at?: Date) => {
    lastTry.current = () => void start(at)
    setError(null)
    if (remote) return startRemote()
    if (!primary && !ungrouped && toClones.length === 0) return setError(t("newSession.needRepo"))
    if (!prompt.trim() && !sh.on) return setError(t("newSession.needPrompt"))
    setBusy(true)
    const text = badges.expand(prompt)
    const first = withRefs(text.trim(), await ready())
    try {
      const list = [...repos]
      for (const url of sh.on && !at_.sandbox ? toClones : []) {
        const path = await cloneInto(url)
        if (!list.includes(path)) list.push(path)
        setToClones((now) => now.slice(1))
      }
      const clones = sh.on || at_.sandbox ? [] : toClones
      const fresh = await Promise.all(list.map((path) => model.client.request<ProbeResult>("repo.probe", { path })))
      const bad = fresh.find((res) => !res.ok)
      if (bad) throw new Error(bad.reason ?? bad.repo)
      const plainNow = fresh.some((res) => res.git === false)
      if (plainNow && fresh.length + clones.length > 1) throw new Error(t("newSession.plainMulti"))
      let created: string | undefined
      let compared: string | undefined
      const request = model.client.request.bind(model.client)
      const launched = (id: string) => showLaunch(model.client, id)
      const mark = (id: string) => model.markOpening(id)
      const picked = list.map((path, i) => ({ repo: fresh[i]?.repo ?? path, baseRef: bases[path] ?? "" }))
      const only = (list.length + clones.length === 1 && !worktree) || plainNow
      const checkout = only ? (picked[0]?.repo ?? clones[0] ?? "") : null
      if (at_.sandbox) created = await spawnInSandbox(model, sandboxRepo, remoteBase, engineId, first, modelValue)
      else if (sh.on) {
        const place = ungrouped ? null : (checkout ?? { repos: picked, branch: branchName.trim() })
        created = await startShell(request, place, text)
      } else if (ungrouped) created = await startUngrouped(request, engineId, first, modelValue, mark, profileValue)
      else if (checkout !== null)
        created = await startInCheckout(
          request,
          checkout,
          engineId,
          text,
          first,
          at,
          modelValue,
          launched,
          mark,
          profileValue,
        )
      else {
        const commandFrom = retryCommandFrom(seed, engineId)
        const alone = list.length === 1 && clones.length === 0
        const place = at_.auto && !at && alone && picks.ids.length <= 1 && attachments.length === 0 && !commandFrom
        const res = await model.client.request<SpawnReply>("task.spawn", {
          ...spawnArgs({
            repos: picked,
            branch: branchName.trim(),
            engine: engineId,
            commandFrom,
            engines: at ? [] : picks.ids,
            prompt: first,
            ...(at ? { at } : {}),
            model: modelValue,
            profile: profileValue,
            clones,
          }),
          ...(place ? { machine: AUTO } : {}),
        })
        if (res.machine) toast(t("newSession.startedOn", { machine: res.machine }))
        created = res.taskIds[0]
        compared = res.groupId
        if (res.pendingStartId && !at) launched(res.pendingStartId)
      }
      if (!sh.on && picks.ids.length <= 1) rememberPreferredEngine(model, engineId)
      if (at) toast(t("newSession.laterSet", { time: formatStartsAt(at) }))
      keepDraft("")
      clear()
      newSession.set(null)
      if (compared) openCompare(compared)
      else if (created) model.selectWhenListed(created)
      if (seed.retryOf && created) offerArchiveOriginal(model, seed.retryOf)
    } catch (err) {
      const round = partialRoundId(err)
      if (round) {
        keepDraft("")
        clear()
        newSession.set(null)
        toast(err instanceof Error ? err.message : String(err), "error")
        openCompare(round)
      } else setError(startError(err))
    } finally {
      setBusy(false)
      setProgress("")
    }
  }

  const promptField = usePromptField({ onChange: setPrompt, onEnter: () => void start() })
  const badges = useLinkBadges({
    model,
    value: prompt,
    onChange: setPrompt,
    area,
    field: promptField,
    onFilePaste: targets?.onPaste,
  })

  const pickMachine = (alias: string): void => {
    repoTouched.current = true
    at_.switchTo(alias, primary)
    setRepoQuery("")
    setError(null)
    setUngrouped(false)
  }

  return (
    <div className={C.NEW_SESSION}>
      <div className={C.HERO}>
        <CelestialPlate scene={seed.sky ?? "orbit"} />
        <h1 className="m-0 font-sans text-title font-semibold text-accent">{t("newSession.title")}</h1>
        <p className="m-0 text-muted narrow:hidden">{t("newSession.tagline")}</p>
      </div>
      <form
        className={C.COMPOSER}
        onSubmit={(e) => {
          e.preventDefault()
          void start()
        }}
      >
        <div className={C.CARD} {...targets?.drop}>
          {targets?.over && <DropHint label={t("layout.composerDrop")} />}
          {!remote && <AttachmentThumbs attachments={attachments} onRemove={remove} />}
          <div className="relative">
            {badges.layer}
            <textarea
              ref={grow}
              className={`${C.PROMPT} ${FIELD}`}
              rows={4}
              spellCheck={false}
              placeholder={t(
                listening ? "voice.listening" : sh.on ? "newSession.shellPlaceholder" : "newSession.placeholder",
              )}
              value={prompt}
              disabled={busy}
              {...badges.field}
            />
          </div>
          <div className={C.CARD_ACTIONS}>
            {targets && (
              <AttachPicker
                className={(talks ? composerAttach : C.cardIcon)(attachments.length > 0)}
                title={t("newSession.attachHint")}
                disabled={busy}
                onFiles={attach}
                onError={setError}
              >
                <span className="sr-only">{t("newSession.attach")}</span>
                <ClipGlyph />
              </AttachPicker>
            )}
            {!talks && <CtrlDictation client={model.client} onText={badges.insert} active={!busy} inline />}
            <DictationButton
              client={model.client}
              context={() => ({
                draft: [prompt.slice(-300), primary, branchName, remotePick?.ref ?? ""].filter(Boolean).join("\n"),
              })}
              onText={(text) => badges.insert(text, !talks)}
              disabled={busy}
              look={talks ? composerHold : (recording) => (recording ? C.cardKey() : C.cardIcon())}
              idle={talks ? t("voice.hold") : undefined}
              face={(state) => (
                <CardMicFace state={state} hold={talks} idle={t("voice.hold")} working={t("voice.working")} />
              )}
              before={
                talks
                  ? undefined
                  : (state, cancel) => <CardTake state={state} cancel={t("voice.cancel")} onCancel={cancel} />
              }
              onRecording={setListening}
            />
            {!(listening && !talks) && (
              <SendButton label={t("newSession.start")} disabled={busy || !(prompt.trim() || sh.on)} card={!talks} />
            )}
          </div>
        </div>
        <div ref={bar} className={C.BAR}>
          <div className={C.BAR_GROUP}>
            {(machines.length > 0 || at_.e2b) && (
              <MachineChip at={at_} onPick={pickMachine} onSilent={() => openMachines(model)} />
            )}
            <ChipPopover
              field="repo"
              yields="keep"
              title={
                !remote && pickedCount > 1 ? t("newSession.repoCount", { count: pickedCount }) : t("newSession.repo")
              }
              label={
                <>
                  <FolderIcon />
                  <span className={C.CHIP_TEXT}>
                    {(remote
                      ? remotePick?.clone
                        ? cloneLabel(remotePick.ref)
                        : repoChipLabel(remotePick ? [remotePick.ref] : [])
                      : repoChipLabel(repos, toClones)) || t("newSession.chooseFolder")}
                  </span>
                </>
              }
            >
              {(close) => (
                <RepoMenu
                  model={model}
                  saved={remote ? remoteList.repos.map(remoteRef) : saved}
                  picked={remote ? (remotePick ? [remotePick.ref] : []) : repos}
                  primary={remote ? "" : primary}
                  home={remote ? "" : home}
                  query={repoQuery}
                  onQuery={setRepoQuery}
                  onToggle={(path, add) => {
                    setError(null)
                    if (!remote) {
                      repoTouched.current = true
                      setUngrouped(false)
                      if (add) return setRepos((now) => toggleRepo(now, path, REPO_CAP - toClones.length))
                      setToClones([])
                      setRepos([path])
                      return close()
                    }
                    setRemotePick({ ref: path, clone: false })
                    close()
                  }}
                  onClone={(source, add) => {
                    setError(null)
                    if (remote) {
                      setRemotePick({ ref: source, clone: true })
                      return close()
                    }
                    repoTouched.current = true
                    setUngrouped(false)
                    if (add) return setToClones((now) => toggleRepo(now, source, REPO_CAP - repos.length))
                    setToClones([source])
                    setRepos([])
                    setRepoQuery("")
                    close()
                  }}
                  cloning={remote ? undefined : toClones}
                  close={close}
                  remote={
                    remote
                      ? {
                          name: machineName,
                          empty: remoteEmpty(machine, remoteList),
                          blocked: remoteList.problem !== "",
                        }
                      : undefined
                  }
                  ungrouped={remote ? undefined : { on: ungrouped, pick: pickUngrouped }}
                />
              )}
            </ChipPopover>
            <BranchChips
              remote={remote || at_.sandbox}
              remotePick={at_.sandbox ? (sandboxRepo ? { ref: sandboxRepo, clone: true } : null) : remotePick}
              remoteBase={remoteBase}
              onRemoteBase={setRemoteBase}
              remoteWorktree={
                remotePlain ? "plain" : remoteCheckoutPath === null ? "required" : remoteInPlace ? "off" : "on"
              }
              ungrouped={ungrouped}
              inPlace={inPlace}
              plain={plain}
              multi={pickedCount > 1}
              onToggleWorktree={() => setWorktree(!worktree)}
              repos={repos}
              probes={probes}
              bases={bases}
              onBase={(path, ref) => setBases((now) => ({ ...now, [path]: ref }))}
              branchName={branchName}
              onBranchName={setBranchName}
            />
          </div>
          <div className={C.BAR_GROUP_END}>
            <EngineChip choice={engineMenu} picks={picks} available={compareAvailable} missing={shown.missing} />
            {!(remote && engineThere) && !picks.comparing && !sh.on && models.length > 0 && (
              <ModelChip models={models} model={modelValue} onModel={setPickedModel} />
            )}
            {profiles.length > 0 && (
              <ProfileChip profiles={profiles} profile={profileValue} onProfile={setPickedProfile} />
            )}
            <ComposerMore
              busy={busy}
              onLater={!remote && !ungrouped && !picks.comparing && !sh.on ? (at) => void start(at) : undefined}
              onInvalid={setError}
              agentPlace={remote ? { machine: machineName, there: engineThere, onPick: at_.setEngineThere } : undefined}
            />
          </div>
        </div>
        <ComposerNote progress={busy ? progress : ""} error={error} busy={busy} onRetry={() => lastTry.current()} />
      </form>
    </div>
  )
}
