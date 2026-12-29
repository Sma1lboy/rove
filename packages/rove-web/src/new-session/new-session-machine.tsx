import { isDiskFull } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { EMPTY_NOTE } from "@sma1lboy/rove-ui/popover-recipes.ts"
import { type ReactNode, useEffect, useState } from "react"
import { type BridgeClient, BridgeRequestError } from "../bridge.ts"
import type { EnginePins } from "../engine-pick/engine-set.ts"
import { t, tuiCopy, useLocale } from "../i18n/index.ts"
import { lastReply, requestRemembered } from "../lib/remembered.ts"
import { type MachineRow, machineLabel, sandboxReady, useMachines } from "../machines/machines-view.tsx"
import type { AppModel } from "../model.ts"
import type { EngineChoice } from "../sessions/task-dialogs.tsx"
import { openConnectors } from "../shell/layout.ts"
import { tc } from "../shell/tui-copy.ts"
import { type NewSessionStart, toast } from "../ui.ts"
import { CHIP_WORD, NOTE } from "../ui/chat/composer.ts"
import { ROW_TITLE_RUNNING } from "../ui/rail/row.ts"
import { BusyDots } from "../ui/status/status-dots.tsx"
import { showLaunch } from "./launches.tsx"
import { TightLabel } from "./new-session-engines.tsx"
import { branchLabel } from "./new-session-icons.tsx"
import { ChipPopover, ChoiceMenu, SearchList } from "./new-session-menus.tsx"
import type { ProbeResult } from "./new-session-probes.ts"
import {
  type RemoteEngine,
  type RemotePick,
  type RemoteRepo,
  type RemoteStartInput,
  carriedPick,
  cloneLabel,
  enginesThere,
  remoteSpawnArgs,
  seedRemotePick,
} from "./new-session-remote.ts"

const REASON_COPY: Readonly<Record<string, string>> = {
  offline: "newSession.remoteOffline",
  outdated: "newSession.remoteOutdated",
}

export const LOCAL = "local"

export const AUTO = "auto"
export type SandboxProvider = "e2b" | "daytona"
export const SANDBOX = "sandbox:e2b"
const SANDBOXES: readonly SandboxProvider[] = ["e2b", "daytona"]
const MANAGE = "manage"
const sandboxId = (provider: SandboxProvider): string => `sandbox:${provider}`
const connectId = (provider: SandboxProvider): string => `sandbox:connect:${provider}`
const sandboxOf = (picked: string): SandboxProvider | null => SANDBOXES.find((one) => picked === sandboxId(one)) ?? null
const connectOf = (picked: string): SandboxProvider | null => SANDBOXES.find((one) => picked === connectId(one)) ?? null
const sandboxNote = (provider: SandboxProvider): string =>
  provider === "e2b" ? "newSession.machineE2bNote" : "newSession.machineDaytonaNote"
const sandboxLabel = (provider: SandboxProvider): string =>
  provider === "e2b" ? "newSession.machineE2b" : "newSession.machineDaytona"
const sandboxOff = (provider: SandboxProvider): string =>
  provider === "e2b" ? "newSession.machineE2bOff" : "newSession.machineDaytonaOff"
const SILENT = "sandbox:silent:"
const AUTO_KEY = "rove.newSession.autoMachine"

function storedAuto(): boolean {
  try {
    return localStorage.getItem(AUTO_KEY) === "1"
  } catch {
    return false
  }
}

interface RemoteReply {
  readonly repos: readonly RemoteRepo[]
  readonly reason?: string
  readonly message?: string
}

export interface RemoteRepos {
  readonly repos: readonly RemoteRepo[]
  readonly loaded: boolean
  readonly problem: string
}

const readRepos = (model: AppModel, machine: string): Promise<RemoteReply> =>
  requestRemembered<RemoteReply>(model, "machines.repos", { machine })

export function usePrefetchRemoteRepos(model: AppModel, machines: readonly MachineRow[]): void {
  const online = machines
    .filter((m) => m.state === "online")
    .map((m) => m.alias)
    .join("\n")
  useEffect(() => {
    for (const alias of online ? [LOCAL, ...online.split("\n")] : []) void readRepos(model, alias).catch(() => {})
  }, [model, online])
}

interface EnginesReply {
  readonly engines: readonly RemoteEngine[]
}

export function useRemoteEngines(model: AppModel, machine: string): readonly RemoteEngine[] {
  const [state, setState] = useState<{ readonly machine: string; readonly reply: EnginesReply } | null>(null)
  useEffect(() => {
    if (!machine) return
    let stale = false
    requestRemembered<EnginesReply>(model, "machines.engines", { machine })
      .then((reply) => !stale && setState({ machine, reply }))
      .catch(() => {})
    return () => {
      stale = true
    }
  }, [model, machine])
  if (!machine) return []
  const reply =
    state?.machine === machine ? state.reply : lastReply<EnginesReply>(model, "machines.engines", { machine })
  return reply?.engines ?? []
}

export function useEnginesOn<E extends { readonly id: string; readonly name: string }>(
  model: AppModel,
  machine: string,
  choice: Pick<EngineChoice, "engine" | "wanted" | "setEngine"> & { readonly engines: readonly E[] },
) {
  const listed = useRemoteEngines(model, machine)
  const there = enginesThere(choice.engines, listed)
  const usable = there.rows.filter((e) => !there.missing.has(e.id))
  const known = [choice.wanted, choice.engine].find((id) => usable.some((e) => e.id === id)) ?? usable[0]?.id
  const engine = (machine && listed.length === 0 ? choice.wanted : known) ?? choice.engine
  return { engines: there.rows, engine, setEngine: choice.setEngine, missing: machine ? there.missing : undefined }
}

export function useCarriedPick(
  model: AppModel,
  list: RemoteRepos,
  onPick: (pick: RemotePick | null) => void,
): (from: string, ref: string | undefined) => void {
  const [carry, setCarry] = useState<{ readonly from: string; readonly ref: string } | null>(null)
  const fromList = useRemoteRepos(model, carry?.from ?? "")
  useEffect(() => {
    if (!carry || !fromList.loaded || !list.loaded) return
    if (!list.problem) onPick(carriedPick(carry.ref, fromList.repos, list.repos))
    setCarry(null)
  }, [carry, fromList, list, onPick])
  return (from, ref) => setCarry(from && ref ? { from, ref } : null)
}

export function useRemoteTarget<E extends { readonly id: string; readonly name: string }>(
  model: AppModel,
  seed: Pick<NewSessionStart, "machine" | "repo" | "baseBranch" | "engineThere">,
  choice: Pick<EngineChoice, "engine" | "wanted" | "setEngine"> & { readonly engines: readonly E[] },
) {
  const machines = useMachines(model)
  const [machine, setMachine] = useState(seed.machine ?? "")
  const [auto, setAuto] = useState(() => !seed.machine && storedAuto())
  const [sandbox, setSandbox] = useState<SandboxProvider | null>(null)
  const e2b = sandboxReady(model, "e2b")
  const daytona = sandboxReady(model, "daytona")
  const remoteList = useRemoteRepos(model, machine)
  const [engineThere, setEngineThere] = useState(seed.engineThere === true)
  const shown = useEnginesOn(model, engineThere ? machine : "", choice)
  usePrefetchRemoteRepos(model, machines)
  const [pick, setPick] = useState<RemotePick | null>(null)
  const [seeded, setSeeded] = useState(false)
  const [base, setBase] = useState((seed.machine && seed.baseBranch) || "")
  const carry = useCarriedPick(model, remoteList, (carried) => setPick((now) => now ?? carried))
  // biome-ignore lint/correctness/useExhaustiveDependencies: seeded once per list load; a later pick or machine switch stands
  useEffect(() => {
    if (!machine || !remoteList.loaded || machine !== seed.machine) return
    setPick((now) => now ?? seedRemotePick(seed.repo, remoteList.repos))
    setSeeded(true)
  }, [remoteList.loaded])
  const listed = lastReply(model, "machines.list") !== undefined
  const gone = machine !== "" && listed && !machines.some((m) => m.alias === machine)
  useEffect(() => {
    if (!gone) return
    setMachine("")
    setPick(null)
    setBase("")
  }, [gone])
  const seeding = machine !== "" && machine === seed.machine && !(seeded && remoteList.loaded)
  return {
    machines,
    machine,
    auto,
    sandbox,
    picked: auto ? AUTO : sandbox ? sandboxId(sandbox) : machine,
    e2b,
    daytona,
    remote: machine !== "",
    machineName: machines.find((m) => m.alias === machine)?.hostLabel || machine,
    remoteList,
    engineThere,
    setEngineThere,
    shown,
    pick: pick ?? (seeding ? seedRemotePick(seed.repo, remoteList.repos) : null),
    setPick(next: RemotePick): void {
      if (next.ref !== pick?.ref) setBase("")
      setPick(next)
    },
    base,
    setBase,
    switchTo(picked: string, localPick: string): void {
      const box = sandboxOf(picked)
      const alias = picked === AUTO || box ? "" : picked
      setAuto(picked === AUTO)
      setSandbox(box)
      try {
        localStorage.setItem(AUTO_KEY, picked === AUTO ? "1" : "0")
      } catch {}
      carry(alias && (machine || LOCAL), machine ? pick?.ref : localPick)
      setMachine(alias)
      setPick(null)
      setBase("")
    },
  }
}

export function useRemoteRepos(model: AppModel, machine: string): RemoteRepos {
  useLocale()
  const [state, setState] = useState<{
    readonly machine: string
    readonly reply: RemoteReply | null
    readonly failed: string
  } | null>(null)
  useEffect(() => {
    if (!machine) return
    let stale = false
    readRepos(model, machine)
      .then((reply) => !stale && setState({ machine, reply, failed: "" }))
      .catch((err: unknown) => !stale && setState({ machine, reply: null, failed: String(err) }))
    return () => {
      stale = true
    }
  }, [model, machine])
  if (!machine) return { repos: [], loaded: true, problem: "" }
  const live = state?.machine === machine ? state : undefined
  const cached = lastReply<RemoteReply>(model, "machines.repos", { machine })
  if (!live && !cached) return { repos: [], loaded: false, problem: "" }
  const reply = live ? live.reply : (cached as RemoteReply)
  if (!reply)
    return { repos: [], loaded: true, problem: t("newSession.remoteFailed", { machine, message: live?.failed ?? "" }) }
  const key = reply.reason ? REASON_COPY[reply.reason] : undefined
  const problem = reply.reason
    ? key
      ? t(key, { machine })
      : t("newSession.remoteFailed", { machine, message: reply.message ?? reply.reason })
    : ""
  return { repos: reply.repos, loaded: true, problem }
}

export function useRemoteProbe(model: AppModel, machine: string, path: string | null): ProbeResult | undefined {
  const [hit, setHit] = useState<{ readonly key: string; readonly probe: ProbeResult } | null>(null)
  const key = machine && path ? `${machine}\n${path}` : ""
  useEffect(() => {
    if (!key) return
    let stale = false
    requestRemembered<ProbeResult>(model, "repo.probe", { machine, path })
      .then((probe) => !stale && setHit({ key, probe }))
      .catch(() => {})
    return () => {
      stale = true
    }
  }, [model, key, machine, path])
  if (!key) return undefined
  if (hit?.key === key) return hit.probe
  return lastReply<ProbeResult>(model, "repo.probe", { machine, path })
}

export function remoteEmpty(machine: string, list: RemoteRepos): string {
  if (list.problem) return list.problem
  return list.loaded ? t("newSession.remoteNone", { machine }) : t("newSession.remoteLoading", { machine })
}

export function MachineChip({
  at,
  onPick,
  onManage,
}: {
  at: {
    readonly machines: readonly MachineRow[]
    readonly e2b: boolean
    readonly daytona: boolean
    readonly picked: string
  }
  onPick: (alias: string) => void
  onManage: () => void
}) {
  useLocale()
  const words = tuiCopy("tasks").machine
  const row = at.machines.find((m) => m.alias === at.picked)
  const chosenBox = sandboxOf(at.picked)
  const name =
    at.picked === AUTO
      ? t("newSession.machineAuto")
      : chosenBox
        ? t(sandboxLabel(chosenBox))
        : at.picked
          ? row?.hostLabel || at.picked
          : t("newSession.thisMachine")
  return (
    <ChipPopover
      field="machine"
      title={t("newSession.machine")}
      label={
        <>
          <Icon name="device-desktop" narrow="lg" />
          <span className={CHIP_WORD}>{name}</span>
        </>
      }
    >
      {(close) => (
        <ChoiceMenu
          heading={t("newSession.machine")}
          options={[
            ...(at.machines.length > 0 || at.e2b || at.daytona || at.picked === AUTO
              ? [{ id: AUTO, label: t("newSession.machineAuto") }]
              : []),
            { id: "", label: t("newSession.thisMachine") },
            ...at.machines
              .filter((m) => !m.sandbox)
              .map((m) => ({ id: m.alias, label: machineLabel(m, words), disabled: m.state !== "online" })),
            ...at.machines
              .filter((m) => m.sandbox)
              .map((m) =>
                m.state === "online"
                  ? { id: m.alias, label: m.hostLabel || m.alias }
                  : { id: SILENT + m.alias, label: t("newSession.sandboxSilent", { machine: m.alias }) },
              ),
            ...SANDBOXES.map((provider) => {
              const ready = provider === "e2b" ? at.e2b : at.daytona
              return ready
                ? { id: sandboxId(provider), label: t(sandboxLabel(provider)) }
                : { id: connectId(provider), label: t(sandboxOff(provider)) }
            }),
            { id: MANAGE, label: t("machines.manage") },
          ]}
          footer={
            at.picked === AUTO || chosenBox ? (
              <p className={`${EMPTY_NOTE} text-muted-foreground`}>
                {at.picked === AUTO ? t("newSession.machineAutoNote") : chosenBox ? t(sandboxNote(chosenBox)) : null}
              </p>
            ) : null
          }
          value={at.picked}
          digits
          onPick={(id) => {
            const connect = connectOf(id)
            if (connect) openConnectors(connect)
            else if (id === MANAGE || id.startsWith(SILENT)) onManage()
            else onPick(id)
            close()
          }}
        />
      )}
    </ChipPopover>
  )
}

export function AgentPlaceChip(props: { machine: string; there: boolean; onPick: (there: boolean) => void }) {
  const { machine } = props
  const here = t("machines.agentHere")
  const there = t("machines.agentThere")
  return (
    <ChipPopover
      field="agent-place"
      yields
      title={t("machines.agentPlace")}
      label={
        <TightLabel
          mark={<Icon name={props.there ? "cloud-computing" : "device-laptop"} narrow="lg" />}
          word={props.there ? there : here}
        />
      }
    >
      {(close) => (
        <ChoiceMenu
          heading={t("machines.agentPlace")}
          options={[
            { id: "", label: here, detail: t("machines.agentHereNote", { machine }) },
            { id: "there", label: there, detail: t("machines.agentThereNote", { machine }) },
          ]}
          value={props.there ? "there" : ""}
          digits
          onPick={(id) => {
            props.onPick(id !== "")
            close()
          }}
        />
      )}
    </ChipPopover>
  )
}

export function RemoteBranchChip(props: { value: string; onPick: (ref: string) => void }) {
  const [query, setQuery] = useState("")
  const typed = query.trim()
  return (
    <ChipPopover
      field="branch"
      yields="high"
      title={t("newSession.branch")}
      label={branchLabel(props.value || t("newSession.branch"))}
    >
      {(close) => (
        <SearchList
          placeholder={t("newSession.branchTypeRef")}
          empty=""
          rows={[{ key: "", text: t("newSession.branchRemoteDefault"), checked: props.value === "" }]}
          query={query}
          onQuery={setQuery}
          extra={typed ? { key: typed, text: typed, checked: props.value === typed } : null}
          onPick={(ref) => {
            props.onPick(ref)
            setQuery("")
            close()
          }}
        />
      )}
    </ChipPopover>
  )
}

interface Spawned {
  readonly taskIds: readonly string[]
  readonly pendingStartId?: string
  readonly sandboxNotice?: string
}

function taskOrLaunch(model: AppModel, res: Spawned): string | undefined {
  if (res.pendingStartId) showLaunch(model.client, res.pendingStartId)
  return res.taskIds[0]
}

export function remoteProgress(pick: RemotePick, machine: string): string {
  return pick.clone
    ? t("newSession.cloningOn", { source: cloneLabel(pick.ref), machine })
    : t("newSession.startingOn", { machine })
}

export async function spawnOnMachine(
  model: AppModel,
  request: BridgeClient["request"],
  input: RemoteStartInput,
): Promise<string | undefined> {
  /* act-ok: 3 new session form shows busy */
  return taskOrLaunch(model, await request<Spawned>("task.spawn", remoteSpawnArgs(input)))
}

export async function spawnInSandbox(
  model: AppModel,
  request: BridgeClient["request"],
  provider: SandboxProvider,
  repo: string,
  baseRef: string,
  engine: string,
  prompt: string,
  pins: EnginePins,
): Promise<string | undefined> {
  /* act-ok: 3 new session form shows busy */
  const res = await request<Spawned>("task.spawn", {
    repo,
    sandbox: provider,
    background: true,
    prompt,
    ...(baseRef ? { baseBranch: baseRef } : {}),
    ...(engine ? { engine } : {}),
    ...pins,
  })
  if (res.sandboxNotice) toast(t("newSession.sandboxNoGithub"))
  return taskOrLaunch(model, res)
}

export function ComposerNote(props: {
  progress: string | null
  error: string | null
  hint?: string
  failure?: ReactNode
  busy: boolean
  onRetry: (() => void) | undefined
}) {
  const { progress, error } = props
  if (props.failure && !progress) return <div className={NOTE}>{props.failure}</div>
  if (!progress && !error) {
    if (!props.hint) return null
    return (
      <div className={NOTE}>
        <output className="text-muted-foreground motion-safe:animate-fade-in" data-field="folder-denied">
          {props.hint}
        </output>
      </div>
    )
  }
  return (
    <div className={NOTE}>
      {progress && (
        <p className="m-0 flex items-center gap-2 text-muted-foreground" data-field="clone-progress">
          <BusyDots />
          <span className={ROW_TITLE_RUNNING}>{progress}</span>
        </p>
      )}
      {error && (
        <div
          className="flex min-w-0 items-center gap-2 motion-safe:animate-fade-in"
          data-field={isDiskFull(error) ? "no-disk-space" : "start-error"}
        >
          <ErrorLine className="min-w-0 flex-1 max-h-24 overflow-y-auto">
            {isDiskFull(error) ? tc("tasks", "toast.noDiskSpace") : error}
          </ErrorLine>
          {props.onRetry && (
            <Button hit="tight" busy={props.busy} onClick={props.onRetry}>
              {t("newSession.retry")}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

export function startError(err: unknown): string {
  if (err instanceof BridgeRequestError && err.code === "CLONE_FAILED") {
    return tc("newTask", "error.cloneFailed", { error: err.message })
  }
  return err instanceof Error ? err.message : String(err)
}

export async function cloneForSession(model: AppModel, url: string, setProgress: (message: string) => void) {
  setProgress(t("newSession.cloning", { source: url }))
  /* act-ok: 3 clone reports progress */
  const res = await model.client.request<{ path: string }>("repo.clone", { url }, setProgress)
  return res.path
}
