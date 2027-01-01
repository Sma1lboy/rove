import { homedir } from "node:os"
import { join, parse } from "node:path"
import { engineSpec } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { installedEngineIds, resetAvailableVendorsCache } from "@sma1lboy/rove-core/engine/routing/account-detect.ts"
import {
  agentSetUp,
  setUpAgent,
  setUpEveryAgent,
  takeAgentOut,
  takeEveryAgentOut,
} from "@sma1lboy/rove-core/engine/routing/agent-setup.ts"
import { type AgentSetUp, engineListed } from "@sma1lboy/rove-core/engine/routing/engine-health.ts"
import {
  type EngineStatus,
  detectEngineStatuses,
  findProgram,
  probeLaunchBinary,
} from "@sma1lboy/rove-core/engine/routing/engine-status.ts"
import { type EngineIntegration, engineIntegrations } from "@sma1lboy/rove-core/engine/routing/integration-status.ts"
import {
  ENGINE_PROFILES_STATE_KEY,
  isValidProfileName,
  listProfilesForVendor,
  parseEngineProfiles,
} from "@sma1lboy/rove-core/engine/routing/profiles.ts"
import {
  defaultEngineCommand,
  engineDisplayName,
  engineInstallWay,
  engineRenamedFrom,
} from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { inEngineOrder } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { type StateSnapshot, loadStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { ALL_VENDORS, isBuiltinVendor } from "@sma1lboy/rove-core/types/vendor.ts"
import { BridgeError } from "../../transport/protocol.ts"
import { bool, text } from "../args.ts"
import { patchStateFile } from "../state-file.ts"
import type { Args, OpTable } from "../types.ts"

const NAME_MAX = 60

const COMMAND_MAX = 500

const ICON_MAX = 200_000

const PROFILE_NOTE_MAX = 120

function rawProfiles(state: StateSnapshot): Record<string, unknown> {
  const raw = state[ENGINE_PROFILES_STATE_KEY]
  return raw && typeof raw === "object" && !Array.isArray(raw) ? { ...(raw as Record<string, unknown>) } : {}
}

function profileName(args: Args): string {
  const name = typeof args.name === "string" ? args.name.trim() : ""
  if (!isValidProfileName(name)) {
    throw new BridgeError("BAD_ARGS", "a profile name is 1-64 letters, digits, dots, dashes or underscores")
  }
  return name
}

export interface EngineDeps {
  readonly load: () => StateSnapshot
  readonly update: (compute: (fresh: StateSnapshot) => StateSnapshot) => void
  readonly installed: () => Promise<readonly string[]>
  readonly statuses: (ids: readonly string[]) => Promise<readonly EngineStatus[]>
  readonly programFound: (program: string) => Promise<boolean>
  readonly integrations: (ids: readonly string[]) => readonly EngineIntegration[]
  readonly engineName: (id: string) => string
  readonly defaultCommand: (id: string) => readonly string[]
  readonly setUpState: (id: string) => Promise<AgentSetUp>
  readonly setUp: (id: string) => Promise<void>
  readonly takeOut: (id: string) => Promise<void>
  readonly setUpAll: () => Promise<void>
  readonly takeAllOut: () => Promise<readonly string[]>
}

export const realDeps: EngineDeps = {
  load: loadStateFile,
  update: patchStateFile,
  installed: () => {
    resetAvailableVendorsCache()
    return installedEngineIds()
  },
  statuses: detectEngineStatuses,
  programFound: (program) => probeLaunchBinary([program], findProgram).then((binary) => binary.found),
  integrations: engineIntegrations,
  engineName: engineDisplayName,
  defaultCommand: defaultEngineCommand,
  setUpState: agentSetUp,
  setUp: setUpAgent,
  takeOut: takeAgentOut,
  setUpAll: setUpEveryAgent,
  takeAllOut: takeEveryAgentOut,
}

function strings(state: StateSnapshot, key: string): string[] {
  const raw = state[key]
  return Array.isArray(raw) ? raw.filter((s): s is string => typeof s === "string" && s.trim().length > 0) : []
}

function trimmed(state: StateSnapshot, key: string): string {
  const raw = state[key]
  return typeof raw === "string" ? raw.trim() : ""
}

export async function engineIds(deps: EngineDeps, state: StateSnapshot): Promise<string[]> {
  const found = [...new Set([...ALL_VENDORS, ...strings(state, "customEngineIds"), ...(await deps.installed())])]
  return inEngineOrder(found, strings(state, "engineOrder"), (id) => id)
}

function canBeDefault(state: StateSnapshot, id: string): boolean {
  return isBuiltinVendor(id) || strings(state, "customEngineIds").includes(id)
}

function isPresent(state: StateSnapshot, id: string, statuses: readonly EngineStatus[]): boolean {
  return engineListed(
    statuses.find((s) => s.vendor === id)?.binary.found,
    strings(state, "customEngineIds").includes(id) || trimmed(state, `engineCommand.${id}`).length > 0,
    false,
  )
}

function effectiveDefault(
  state: StateSnapshot,
  ids: readonly string[],
  statuses: readonly EngineStatus[],
): string | null {
  const off = strings(state, "disabledEngineIds")
  const present = ids.filter((id) => isPresent(state, id, statuses))
  const pool = present.length > 0 ? present : ids
  const stored = trimmed(state, "defaultVendor")
  if (stored && canBeDefault(state, stored) && !off.includes(stored) && pool.includes(stored)) return stored
  const unsorted = inEngineOrder(pool, [...ALL_VENDORS, ...strings(state, "customEngineIds")], (id) => id)
  return unsorted.find((id) => canBeDefault(state, id) && !off.includes(id)) ?? null
}

function listedId(args: Args, ids: readonly string[]): string {
  const id = text(args, "id", 64)
  if (!ids.includes(id)) throw new BridgeError("BAD_ARGS", `${id} is not a listed engine`)
  return id
}

const without = (list: readonly string[], id: string): string[] => list.filter((x) => x !== id)

function afterLeaving(
  state: StateSnapshot,
  ids: readonly string[],
  id: string,
  off: readonly string[],
  statuses: readonly EngineStatus[],
) {
  const remaining = ids.filter((x) => x !== id && !off.includes(x) && isPresent(state, x, statuses))
  if (remaining.length === 0) throw new BridgeError("LAST_ENGINE", "this is the last enabled engine; it stays on")
  if (effectiveDefault(state, ids, statuses) !== id) return {}
  const next = remaining.find((x) => canBeDefault(state, x))
  if (!next) throw new BridgeError("LAST_ENGINE", "no other enabled engine can take over as the default")
  return { defaultVendor: next }
}

async function runEnginesSettings(deps: EngineDeps) {
  const state = deps.load()
  const ids = await engineIds(deps, state)
  const [statuses, setUps, integrations] = await Promise.all([
    deps.statuses(ids).catch((): readonly EngineStatus[] => []),
    Promise.all(ids.map((id) => deps.setUpState(id).catch((): AgentSetUp => ({ state: "none" })))),
    Promise.resolve(deps.integrations(ids)).catch((): readonly EngineIntegration[] => []),
  ])
  const off = strings(state, "disabledEngineIds")
  const custom = strings(state, "customEngineIds")
  const current = effectiveDefault(state, ids, statuses)
  return {
    defaultId: current,
    engines: ids.map((id, at) => {
      const profiles = listProfilesForVendor(id, parseEngineProfiles(state[ENGINE_PROFILES_STATE_KEY]))
      const status = statuses.find((s) => s.vendor === id)
      const integration = integrations.find((i) => i.vendor === id)
      const override = trimmed(state, `engineCommand.${id}`)
      const command = override ? override.split(/\s+/) : deps.defaultCommand(id)
      const account = status?.account
      return {
        id,
        name: deps.engineName(id),
        builtin: isBuiltinVendor(id),
        custom: custom.includes(id),
        enabled: !off.includes(id),
        isDefault: id === current,
        canBeDefault: canBeDefault(state, id),
        binary: command[0] ?? null,
        command: command.join(" "),
        commandIsOwn: override.length > 0,
        customized: override.length > 0 || trimmed(state, `engineName.${id}`).length > 0,
        renamedFrom: engineRenamedFrom(id, trimmed(state, `engineName.${id}`)) ?? null,
        protocol: trimmed(state, `engineProtocol.${id}`) || null,
        binaryFound: status ? status.binary.found : null,
        install: engineInstallWay(id)?.command ?? null,
        binaryPath: status?.binary.found ? (status.binary.path ?? null) : null,
        login:
          !status || account === null || account === undefined || status.accountError
            ? "unknown"
            : account.kind === "none"
              ? "no"
              : "yes",
        hooks: integration?.hooksSupported ? integration.hookState : "unsupported",
        markers: integration?.markers ?? false,
        screen: integration?.screen ?? false,
        setUp: setUps[at] ?? { state: "none" },
        profilable: Boolean(engineSpec(id).profileConfig),
        profiles: profiles.map(({ name, description }) => ({ name, description: description ?? "" })),
      }
    }),
  }
}

async function runEngineSetEnabled(deps: EngineDeps, args: Args) {
  const state = deps.load()
  const ids = await engineIds(deps, state)
  const id = listedId(args, ids)
  const enabled = bool(args, "enabled")
  const statuses = enabled ? [] : await deps.statuses(ids).catch((): readonly EngineStatus[] => [])
  deps.update((fresh) => {
    const off = strings(fresh, "disabledEngineIds")
    if (enabled) return { disabledEngineIds: without(off, id) }
    if (off.includes(id)) return {}
    return { disabledEngineIds: [...off, id], ...afterLeaving(fresh, ids, id, off, statuses) }
  })
  return { id, enabled }
}

async function runEngineSetOrder(deps: EngineDeps, args: Args) {
  const state = deps.load()
  const ids = await engineIds(deps, state)
  const picked = args.ids
  if (!Array.isArray(picked) || !picked.every((x) => typeof x === "string")) {
    throw new BridgeError("BAD_ARGS", "ids must be a list of engine ids")
  }
  for (const id of picked as string[]) {
    if (!ids.includes(id)) throw new BridgeError("BAD_ARGS", `${id} is not a listed engine`)
  }
  if (new Set(picked).size !== picked.length) throw new BridgeError("BAD_ARGS", "ids must not repeat")
  const order = [...(picked as string[]), ...ids.filter((id) => !(picked as string[]).includes(id))]
  deps.update(() => ({ engineOrder: order }))
  return { ids: order }
}

async function runEngineSetDefault(deps: EngineDeps, args: Args) {
  const state = deps.load()
  const ids = await engineIds(deps, state)
  const id = listedId(args, ids)
  if (!canBeDefault(state, id)) {
    throw new BridgeError("BAD_ARGS", `${id} cannot be the default; only built-in and custom engines can`)
  }
  deps.update((fresh) => {
    const off = strings(fresh, "disabledEngineIds")
    return {
      defaultVendor: id,
      lastActiveVendor: id,
      ...(off.includes(id) ? { disabledEngineIds: without(off, id) } : {}),
    }
  })
  return { id }
}

async function runEngineRename(deps: EngineDeps, args: Args) {
  const state = deps.load()
  const id = listedId(args, await engineIds(deps, state))
  const raw = typeof args.name === "string" ? args.name.trim() : ""
  // biome-ignore lint/suspicious/noControlCharactersInRegex: refusing control characters is the point
  if (raw.length > NAME_MAX || /[\u0000-\u001f\u007f]/.test(raw)) {
    throw new BridgeError("BAD_ARGS", `name must be at most ${NAME_MAX} printable characters`)
  }
  deps.update(() => ({ [`engineName.${id}`]: raw.length > 0 ? raw : undefined }))
  return { id, name: raw.length > 0 ? raw : deps.engineName(id) }
}

const PNG = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/

function programOf(command: string): string {
  const word = command.match(/^"([^"]+)"|^'([^']+)'|^(\S+)/)
  const program = word?.[1] ?? word?.[2] ?? word?.[3] ?? ""
  return program.startsWith("~/") ? join(homedir(), program.slice(2)) : program
}

async function runEngineAdd(deps: EngineDeps, args: Args) {
  const command = typeof args.command === "string" ? args.command.trim().split(/\s+/).join(" ") : ""
  const program = programOf(command)
  const name = (typeof args.name === "string" ? args.name.trim() : "") || parse(program).name
  const image = typeof args.image === "string" ? args.image : ""
  const plain = (text: string, max: number) =>
    // biome-ignore lint/suspicious/noControlCharactersInRegex: refusing control characters is the point
    text.length > 0 && text.length <= max && !/[\u0000-\u001f\u007f]/.test(text)
  if (!plain(command, COMMAND_MAX)) {
    throw new BridgeError("BAD_ARGS", `command must be 1 to ${COMMAND_MAX} printable characters`)
  }
  if (!plain(name, NAME_MAX)) throw new BridgeError("BAD_ARGS", `name must be 1 to ${NAME_MAX} printable characters`)
  if (image && (image.length > ICON_MAX || !PNG.test(image))) {
    throw new BridgeError("BAD_ARGS", `image must be a PNG data URL under ${ICON_MAX} characters`)
  }
  if (!(await deps.programFound(program))) {
    throw new BridgeError("NO_PROGRAM", `${program} is not on this computer`, { program })
  }
  const ids = await engineIds(deps, deps.load())
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "agent"
  let id = slug
  for (let n = 2; ids.includes(id); n++) id = `${slug}-${n}`
  deps.update((fresh) => ({
    customEngineIds: [...strings(fresh, "customEngineIds"), id],
    [`engineCommand.${id}`]: command,
    [`engineName.${id}`]: name,
    ...(image ? { [`engineIcon.${id}`]: image } : {}),
  }))
  return { id, name, command }
}

async function runEngineSetCommand(deps: EngineDeps, args: Args) {
  const state = deps.load()
  const id = listedId(args, await engineIds(deps, state))
  const raw = typeof args.command === "string" ? args.command.trim().split(/\s+/).join(" ") : ""
  // biome-ignore lint/suspicious/noControlCharactersInRegex: refusing control characters is the point
  if (raw.length > COMMAND_MAX || /[\u0000-\u001f\u007f]/.test(raw)) {
    throw new BridgeError("BAD_ARGS", `command must be at most ${COMMAND_MAX} printable characters`)
  }
  const own = raw.length > 0 && raw !== deps.defaultCommand(id).join(" ")
  deps.update(() => ({ [`engineCommand.${id}`]: own ? raw : undefined }))
  return { id, command: own ? raw : deps.defaultCommand(id).join(" ") }
}

async function runEngineSetIcon(deps: EngineDeps, args: Args) {
  const id = listedId(args, await engineIds(deps, deps.load()))
  const image = typeof args.image === "string" ? args.image : ""
  if (image && (image.length > ICON_MAX || !PNG.test(image))) {
    throw new BridgeError("BAD_ARGS", `image must be a PNG data URL under ${ICON_MAX} characters`)
  }
  deps.update(() => ({ [`engineIcon.${id}`]: image || undefined }))
  return { id }
}

async function runEngineProfileSave(deps: EngineDeps, args: Args) {
  const id = listedId(args, await engineIds(deps, deps.load()))
  if (!engineSpec(id).profileConfig) throw new BridgeError("BAD_ARGS", `${id} has no config directory to isolate`)
  const name = profileName(args)
  const description = typeof args.description === "string" ? args.description.trim() : ""
  // biome-ignore lint/suspicious/noControlCharactersInRegex: refusing control characters is the point
  if (description.length > PROFILE_NOTE_MAX || /[\u0000-\u001f\u007f]/.test(description)) {
    throw new BridgeError("BAD_ARGS", `description must be at most ${PROFILE_NOTE_MAX} printable characters`)
  }
  deps.update((fresh) => {
    const all = rawProfiles(fresh)
    const was = all[name] && typeof all[name] === "object" ? (all[name] as Record<string, unknown>) : {}
    const owner = was.vendor ?? was.engine
    if (owner !== undefined && owner !== id) {
      throw new BridgeError("PROFILE_TAKEN", `profile ${name} already belongs to ${String(owner)}`)
    }
    const { description: _old, ...kept } = was
    all[name] = { ...kept, vendor: id, ...(description ? { description } : {}) }
    return { [ENGINE_PROFILES_STATE_KEY]: all }
  })
  return { id, name }
}

async function runEngineProfileRemove(deps: EngineDeps, args: Args) {
  const name = profileName(args)
  deps.update((fresh) => {
    const all = rawProfiles(fresh)
    delete all[name]
    return { [ENGINE_PROFILES_STATE_KEY]: Object.keys(all).length > 0 ? all : undefined }
  })
  return { name }
}

async function runEngineReset(deps: EngineDeps, args: Args) {
  const state = deps.load()
  const ids = await engineIds(deps, state)
  const id = listedId(args, ids)
  const clear = { [`engineCommand.${id}`]: undefined, [`engineName.${id}`]: undefined }
  const statuses = strings(state, "customEngineIds").includes(id)
    ? await deps.statuses(ids).catch((): readonly EngineStatus[] => [])
    : []
  let removed = false
  deps.update((fresh) => {
    const custom = strings(fresh, "customEngineIds")
    if (!custom.includes(id)) return clear
    removed = true
    const off = strings(fresh, "disabledEngineIds")
    const handoff = off.includes(id) ? {} : afterLeaving(fresh, ids, id, off, statuses)
    return {
      ...clear,
      [`engineProtocol.${id}`]: undefined,
      customEngineIds: without(custom, id),
      disabledEngineIds: without(off, id),
      ...handoff,
    }
  })
  return { id, removed }
}

export function createEngineOps(deps: EngineDeps): OpTable {
  return {
    "engines.settings": {
      kind: "read",
      destructive: false,
      wraps: "settings Engines section: registry + detectEngineStatuses + engineIntegrations + state.json switches",
      run: () => runEnginesSettings(deps),
    },
    "engine.setUp": {
      kind: "write",
      destructive: true,
      wraps:
        "setUpAgent (engine/routing/agent-setup.ts): Rove's hooks and skill into one engine, or with `all` into every engine found, also after they were taken out",
      async run(args) {
        if (args.all === true) {
          await deps.setUpAll()
          return {}
        }
        const id = listedId(args, await engineIds(deps, deps.load()))
        await deps.setUp(id)
        return { id }
      },
    },
    "engine.takeOut": {
      kind: "write",
      destructive: true,
      wraps:
        "takeAgentOut (engine/routing/agent-setup.ts): Rove's hooks and skill out of one engine, or with `all` out of every engine, remembered",
      async run(args) {
        if (args.all === true) return { left: await deps.takeAllOut() }
        const id = listedId(args, await engineIds(deps, deps.load()))
        await deps.takeOut(id)
        return { id }
      },
    },
    "engine.setEnabled": {
      kind: "write",
      destructive: true,
      wraps: "state.json disabledEngineIds (+ defaultVendor handoff), as Settings → Engines `space`",
      run: (args) => runEngineSetEnabled(deps, args),
    },
    "engine.setOrder": {
      kind: "write",
      destructive: true,
      wraps: "state.json engineOrder, the order Settings → Engines lists engines in (drag to reorder)",
      run: (args) => runEngineSetOrder(deps, args),
    },
    "engine.setDefault": {
      kind: "write",
      destructive: true,
      wraps: "state.json defaultVendor (+ re-enables it), as Settings → Engines `d`",
      run: (args) => runEngineSetDefault(deps, args),
    },
    "engine.rename": {
      kind: "write",
      destructive: true,
      wraps: "state.json engineName.<id>, as Settings → Engines `r` (blank clears)",
      run: (args) => runEngineRename(deps, args),
    },
    "engine.add": {
      kind: "write",
      destructive: true,
      wraps:
        "state.json customEngineIds + engineCommand.<id> + engineName.<id>, as Settings → Engines `+ Add engine`; the id is made from the name, a blank name is the program's, and a program that is not on this computer is refused (NO_PROGRAM)",
      run: (args) => runEngineAdd(deps, args),
    },
    "engine.setCommand": {
      kind: "write",
      destructive: true,
      wraps: "state.json engineCommand.<id>, as Settings → Engines Enter (blank or the default clears)",
      run: (args) => runEngineSetCommand(deps, args),
    },
    "engine.setIcon": {
      kind: "write",
      destructive: true,
      wraps:
        "state.json engineIcon.<id>, a PNG data URL every client draws in place of the engine's icon (blank clears)",
      run: (args) => runEngineSetIcon(deps, args),
    },
    "engine.profile.save": {
      kind: "write",
      destructive: true,
      wraps: "state.json engineProfiles.<name> (vendor + description); env and settings on an existing entry are kept",
      run: (args) => runEngineProfileSave(deps, args),
    },
    "engine.profile.remove": {
      kind: "write",
      destructive: true,
      wraps: "state.json engineProfiles.<name>; the profile's directory and its sign-in stay on disk",
      run: (args) => runEngineProfileRemove(deps, args),
    },
    "engine.reset": {
      kind: "write",
      destructive: true,
      wraps: "state.json engineCommand/engineName/engineProtocol/customEngineIds, as Settings → Engines `x`",
      run: (args) => runEngineReset(deps, args),
    },
  }
}

export function preferredOfferableEngine(
  engines: readonly { readonly id: string; readonly enabled: boolean }[],
  preferred: string,
  all?: boolean,
): string {
  const offerable = all ? engines.filter((e) => e.enabled) : engines
  return offerable.some((e) => e.id === preferred) ? preferred : (offerable[0]?.id ?? preferred)
}

export const engineOps: OpTable = createEngineOps(realDeps)
