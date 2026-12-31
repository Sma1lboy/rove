import { SendOrStop } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { useGrow } from "@sma1lboy/rove-ui/grow.ts"
import { focusAfterPress } from "@sma1lboy/rove-ui/lib/focus-after-press.ts"
import { useEffect, useRef, useState } from "react"
import { EngineSetChip } from "../engine-pick/engine-chip.tsx"
import { panelRows } from "../engine-pick/engine-rows.ts"
import { useEngineSets } from "../engine-pick/engine-set.ts"
import { t, useLocale } from "../i18n/index.ts"
import { isTouch } from "../keys/key-hints.ts"
import { covered, focusIsLoose, onceUncovered } from "../lib/focus-trap.ts"
import { lastReply, requestRemembered } from "../lib/remembered.ts"
import { useReturnField } from "../lib/soft-return.ts"
import { openMachines } from "../machines/machines-dialog.tsx"
import type { AppModel } from "../model.ts"
import { useLinkBadges } from "../review/link-badges.tsx"
import { seededBases, seededRepos } from "../sessions/retry-seed.ts"
import { SessionAction } from "../sessions/session-action.tsx"
import { useEngineChoice } from "../sessions/task-dialogs.tsx"
import { EngineFailure } from "../terminal/failure/engine-failure.tsx"
import { AttachPicker, AttachmentThumbs, useAttachments, useFileDrop } from "../transcript/attachments.tsx"
import { usePromptField } from "../transcript/prompt-field.ts"
import {
  type NewSessionStart,
  dialog,
  menu,
  newSession,
  startNewTask,
  startNewUngrouped,
  temporarySession,
} from "../ui.ts"
import * as C from "../ui/chat/composer.ts"
import {
  CardMicFace,
  CardTake,
  ClipGlyph,
  DropHint,
  SendButton,
  composerAttach,
  composerHold,
} from "../ui/chat/term-composer.tsx"
import { useKeyboardScroll } from "../ui/controls/grow.ts"
import { useTightBar } from "../ui/controls/tight-bar.ts"
import { FIELD } from "../ui/review/link-badge.ts"
import { CtrlDictation } from "../voice/ctrl-dictation.tsx"
import { DictationButton, talksFirst, useVoiceHosted } from "../voice/dictation-button.tsx"
import { voiceTouch } from "../voice/this-browser.ts"
import { useLeaveOnOpen, useSessionAttempt } from "./new-session-attempt.ts"
import { BranchChips } from "./new-session-branch.tsx"
import { WORKTREE_KEY, draftPlace, keepPlace, seedFiles, usePromptDraft } from "./new-session-draft.ts"
import { missingEngine, useEngineCompare } from "./new-session-engines.tsx"
import { NewSessionFrame, useFallbackRepo } from "./new-session-frame.tsx"
import {
  AgentPlaceChip,
  ComposerNote,
  MachineChip,
  remoteEmpty,
  useRemoteProbe,
  useRemoteTarget,
} from "./new-session-machine.tsx"
import { AdvancedOptions, ComposerMore } from "./new-session-more.tsx"
import { useRepoProbes } from "./new-session-probes.ts"
import { remoteCheckout, remoteRef } from "./new-session-remote.ts"
import { RepoChip } from "./new-session-repo-menu.tsx"
import { useShellPick } from "./new-session-shell.ts"
import { useSessionSubmit } from "./new-session-submit.ts"
import { REPO_CAP, canDismissNewSession, startsInPlace, toggleRepo } from "./new-session.ts"
import { PreparingWorktree } from "./preparing-worktree.tsx"

export { startNewTask, startNewUngrouped }

function StartButton(props: { talks: boolean; label: string; ready: boolean }) {
  if (props.talks) return <SendButton label={props.label} disabled={!props.ready} />
  return (
    <SendOrStop stops={false} ready={props.ready} busy={false} sendLabel={props.label} stopLabel="" onStop={() => {}} />
  )
}

export function StartComposer({ model, seed }: { model: AppModel; seed: NewSessionStart }) {
  useLocale()
  const fallback = useFallbackRepo(model)
  const choice = useEngineChoice(model, seed.engine, undefined, seed)
  const lastSaved = lastReply<{ repos: string[] }>(model, "repos.list")?.repos
  const startOf = (list?: readonly string[]) =>
    seed.ungrouped ? undefined : ((seed.machine ? undefined : seed.repo) ?? fallback ?? list?.[0])
  const [saved, setSaved] = useState<readonly string[]>(lastSaved ?? [])
  const [home, setHome] = useState(() => lastReply<{ home: string }>(model, "fs.subdirs", { path: "~/" })?.home ?? "")
  const [back] = useState(() => draftPlace(seed))
  const [repos, setRepos] = useState<readonly string[]>(() => back?.repos ?? seededRepos(startOf(lastSaved), seed))
  const probes = useRepoProbes(model, repos)
  const repoTouched = useRef(back !== null)
  const [ungrouped, setUngrouped] = useState(seed.ungrouped === true && !back)
  const [toClones, setToClones] = useState<readonly string[]>(back?.clones ?? [])
  const pickUngrouped = (close: () => void): void => {
    repoTouched.current = true
    setUngrouped(true)
    setRepos([])
    setToClones([])
    close()
    toPrompt()
  }
  const [bases, setBases] = useState<Readonly<Record<string, string>>>(
    () => back?.bases ?? seededBases(startOf(lastSaved), seed),
  )
  const [branchName, setBranchName] = useState("")
  const [repoQuery, setRepoQuery] = useState("")
  const [prompt, setPrompt] = usePromptDraft(seed)
  const { run, request, busy, blocked, error, failure, setError, retry } = useSessionAttempt(
    model.client,
    seed.retryOf ? seed : undefined,
  )
  const [worktree, setWorktreeState] = useState(() => seed.worktree ?? localStorage.getItem(WORKTREE_KEY) !== "0")
  const setWorktree = (on: boolean): void => {
    localStorage.setItem(WORKTREE_KEY, on ? "1" : "0")
    setWorktreeState(on)
  }
  const {
    attachments,
    attach,
    remove,
    retry: retryAttachment,
    open,
    ready,
    clear,
  } = useAttachments(model, seedFiles(model, seed))
  const early = useLeaveOnOpen(model, seed, clear)
  useEffect(() => {
    if (seed.retryOf || seed.machine) return
    keepPlace(prompt.trim() || attachments.length ? { repos, clones: toClones, bases } : null)
  }, [seed.retryOf, seed.machine, repos, toClones, bases, prompt, attachments.length])
  const area = useRef<HTMLTextAreaElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const grow = useReturnField(useGrow(prompt, area))
  const scroller = useKeyboardScroll(`${prompt.length}:${attachments.length}`)
  const voiceHosted = useVoiceHosted(model.client)
  const [listening, setListening] = useState(false)

  const talks = voiceTouch() && voiceHosted === true
  const at_ = useRemoteTarget(model, seed, choice)
  const { machine, remote, machineName, remoteList, engineThere, shown } = at_
  const { pick: remotePick, setPick: setRemotePick, base: remoteBase, setBase: setRemoteBase } = at_
  const [advanced, expand] = useState(remote || at_.auto)
  const sh = useShellPick(shown, !remote)
  // biome-ignore lint/correctness/useExhaustiveDependencies: machine is the trigger, not read
  useEffect(() => setError(null), [machine])
  const fileDrop = useFileDrop((files) => {
    if (!busy) void attach(files)
  })
  const targets = sh.on ? null : fileDrop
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

  const toPrompt = () => {
    if (window.matchMedia("(pointer: fine)").matches) area.current?.focus()
  }
  const pickedCount = repos.length + toClones.length
  const plain = repos.some((path) => probes[path]?.git === false)
  const inPlace = !remote && startsInPlace(worktree, plain, pickedCount)
  const remotePath = remote ? remoteCheckout(remotePick, remoteList.repos) : null
  const remoteProbe = useRemoteProbe(model, machine, remotePath)
  const remotePlain = remoteProbe?.git === false
  const remoteCheckoutPath = engineThere ? null : remotePath
  const remoteInPlace = remoteCheckoutPath !== null && !worktree && !remotePlain
  const primary = repos[0] ?? ""
  const sandboxRepo = primary || (toClones[0] ?? "")

  useEffect(() => {
    if (talksFirst(model.client)) return
    if (covered()) return onceUncovered(() => focusIsLoose() && area.current?.focus())
    area.current?.focus()
  }, [model.client])

  const wasBusy = useRef(busy)
  useEffect(() => {
    if (wasBusy.current && !busy && error) area.current?.focus()
    wasBusy.current = busy
  }, [busy, error])
  useEffect(() => {
    if (busy) focusAfterPress(area.current, formRef.current, isTouch())
  }, [busy])

  const dismissState = useRef({ empty: true, busy: false })
  dismissState.current = { empty: prompt.trim() === "" && attachments.length === 0, busy }
  useEffect(() => {
    if (temporarySession(seed)) return
    const onKey = (e: KeyboardEvent) => {
      if (newSession.get() !== seed) return
      const popup =
        dialog.get() !== null ||
        menu.get() !== null ||
        document.querySelector('[role="menu"],[role="listbox"],[data-engine-panel],dialog[open]') !== null
      const targetHasText = e.target instanceof HTMLInputElement && e.target.value.trim() !== ""
      if (!canDismissNewSession(e, { ...dismissState.current, overlayOpen: popup, targetHasText })) return
      e.preventDefault()
      newSession.set(null)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [seed])

  const compareAvailable = !remote && !ungrouped && !inPlace && !sh.on
  const compare = useEngineCompare(sh.choice, compareAvailable)
  const engineMenu = compare.on ? shown : sh.choice
  const from = seed.pins || seed.retryOf ? { engine: seed.engine, ...seed.pins } : undefined
  const sets = useEngineSets(engineMenu.engines, engineMenu.engine, from)
  const bar = useTightBar()
  const engineName = shown.engines.find((e) => e.id === engineId)?.name ?? engineId

  const startRef = useRef<(at?: Date) => Promise<void>>(async () => {})
  const promptField = usePromptField({ onChange: setPrompt, onEnter: () => void startRef.current() })
  const badges = useLinkBadges({
    model,
    value: prompt,
    onChange: setPrompt,
    area,
    field: promptField,
    layer: C.PROMPT_PAD,
    onFilePaste: busy ? undefined : targets?.onPaste,
  })
  const { slow, progress, start } = useSessionSubmit({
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
    sandbox: at_.sandbox,
    auto: at_.auto,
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
    missingEngines: shown.missing,
    shellOn: sh.on,
    pickIds: compare.ids,
    prompt,
    expandPrompt: badges.expand,
    readyAttachments: ready,
    clearAttachments: clear,
    attachmentCount: attachments.length,
    early,
    run,
    request,
    setError,
  })
  const elsewhere = (remote && engineThere) || at_.sandbox !== null
  const lacks = sh.on || elsewhere ? undefined : missingEngine(shown.engines, engineId)
  const stopped = failure ?? lacks
  const lacked = useRef(lacks?.vendor)
  useEffect(() => {
    if (lacked.current && !lacks) toPrompt()
    lacked.current = lacks?.vendor
  })
  startRef.current = async (at) => (lacks ? undefined : start(at))

  const canSchedule = !remote && !ungrouped && !compare.on && !sh.on
  const pickMachine = (alias: string): void => {
    repoTouched.current = true
    at_.switchTo(alias, primary)
    setRepoQuery("")
    setUngrouped(false)
  }
  if (slow) return <PreparingWorktree title={prompt} />
  return (
    <NewSessionFrame seed={seed} scroller={scroller}>
      <form
        ref={formRef}
        className={C.SESSION_COMPOSER}
        onSubmit={(e) => {
          e.preventDefault()
          void startRef.current()
        }}
      >
        {seed.retryOf && (
          <div className="contents" inert={busy}>
            <SessionAction seed={seed} source={seed.retryOf.label} target={engineName} />
          </div>
        )}
        <div className="contents" inert={busy}>
          <AdvancedOptions open={advanced} onToggle={() => expand(!advanced)}>
            <MachineChip at={at_} onPick={pickMachine} onManage={() => openMachines(model, pickMachine)} />
            {remote && <AgentPlaceChip machine={machineName} there={engineThere} onPick={at_.setEngineThere} />}
            <ComposerMore busy={busy} onLater={canSchedule && !lacks ? (at) => void start(at) : undefined} />
          </AdvancedOptions>
        </div>
        <div className={C.CARD} data-keep-clear="" {...(busy ? {} : targets?.drop)}>
          {targets?.over && <DropHint label={t("layout.composerDrop")} />}
          <div className="contents" inert={busy}>
            <AttachmentThumbs
              attachments={attachments}
              onRemove={remove}
              onRetry={retryAttachment}
              onOpen={open}
              returnFocus={area}
            />
          </div>
          <div className={C.PROMPT_BOX}>
            {badges.layer}
            <textarea
              ref={grow}
              className={`${C.PROMPT} ${FIELD}`}
              rows={1}
              spellCheck={false}
              placeholder={t(
                listening ? "voice.listening" : sh.on ? "newSession.shellPlaceholder" : "newSession.placeholder",
              )}
              value={prompt}
              {...badges.field}
              readOnly={busy}
            />
          </div>
          <div className={C.CARD_ACTIONS} inert={busy}>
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
              <StartButton
                talks={talks}
                label={t("newSession.start")}
                ready={!(blocked || busy || lacks || !(prompt.trim() || sh.on || attachments.length))}
              />
            )}
          </div>
        </div>
        <div data-align-controls ref={bar} className={C.BAR} inert={busy}>
          <div className={C.BAR_GROUP}>
            <RepoChip
              model={model}
              remote={remote}
              pickedCount={pickedCount}
              remotePick={remotePick}
              repos={repos}
              toClones={toClones}
              saved={remote ? remoteList.repos.map(remoteRef) : saved}
              primary={primary}
              home={home}
              query={repoQuery}
              onQuery={setRepoQuery}
              onToggle={(path, add, close) => {
                setError(null)
                if (!remote) {
                  repoTouched.current = true
                  setUngrouped(false)
                  if (add) return setRepos((now) => toggleRepo(now, path, REPO_CAP - toClones.length))
                  setToClones([])
                  setRepos([path])
                } else setRemotePick({ ref: path, clone: false })
                setRepoQuery("")
                close()
                toPrompt()
              }}
              onClone={(source, add, close) => {
                setError(null)
                if (remote) {
                  setRemotePick({ ref: source, clone: true })
                  close()
                  return toPrompt()
                }
                repoTouched.current = true
                setUngrouped(false)
                if (add) return setToClones((now) => toggleRepo(now, source, REPO_CAP - repos.length))
                setToClones([source])
                setRepos([])
                setRepoQuery("")
                close()
                toPrompt()
              }}
              remoteInfo={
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
            <BranchChips
              remote={remote || at_.sandbox !== null}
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
            <EngineSetChip
              look="bar"
              engines={panelRows(engineMenu.engines, shown.missing)}
              sets={sets}
              onEngine={engineMenu.setEngine}
              compare={compare}
            />
          </div>
        </div>
        <div className="contents" inert={busy}>
          <ComposerNote
            progress={busy ? progress : ""}
            error={error}
            hint={
              remoteProbe?.denied && !remoteList.problem
                ? t("newSession.remoteFolderDenied", { machine: machineName })
                : undefined
            }
            failure={
              stopped && (
                <EngineFailure
                  model={model}
                  failure={stopped}
                  elsewhere={elsewhere}
                  busy={busy}
                  onRetry={retry ? () => void start(retry.at) : undefined}
                />
              )
            }
            busy={busy}
            onRetry={retry ? () => void start(retry.at) : undefined}
          />
        </div>
      </form>
    </NewSessionFrame>
  )
}
