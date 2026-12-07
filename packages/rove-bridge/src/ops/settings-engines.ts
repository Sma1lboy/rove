import { installedEngineIds, resetAvailableVendorsCache } from "@sma1lboy/rove-core/engine/account-detect.ts"
import { engineListed } from "@sma1lboy/rove-core/engine/engine-health.ts"
import { type EngineStatus, detectEngineStatuses } from "@sma1lboy/rove-core/engine/engine-status.ts"
import { type EngineIntegration, engineIntegrations } from "@sma1lboy/rove-core/engine/integration-status.ts"
import {
  defaultEngineCommand,
  engineDisplayName,
  engineInstallCommand,
  engineRenamedFrom,
} from "@sma1lboy/rove-core/engine/interactive-command.ts"
import {
  ENGINE_PROFILES_STATE_KEY,
  isValidProfileName,
  listProfilesForVendor,
  parseEngineProfiles,
} from "@sma1lboy/rove-core/engine/profiles.ts"
import { engineSpec } from "@sma1lboy/rove-core/engine/registry.ts"
import { installSkillErrors, missingSkillNames } from "@sma1lboy/rove-core/lib/skill-install.ts"
import { inEngineOrder } from "@sma1lboy/rove-core/state/repos.ts"
import { type StateSnapshot, loadStateFile, updateStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { ALL_VENDORS, isBuiltinVendor } from "@sma1lboy/rove-core/types/vendor.ts"
import { BridgeError } from "../protocol.ts"
import { bool, text } from "./args.ts"
import type { Args, OpTable } from "./types.ts"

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
  readonly integrations: (ids: readonly string[]) => readonly EngineIntegration[]
  readonly engineName: (id: string) => string
  readonly defaultCommand: (id: string) => readonly string[]
  readonly installSkill: () => string | null
  readonly skillMissing: () => Promise<readonly string[]>
}

export const realDeps: EngineDeps = {
  load: loadStateFile,
  update: (compute) => {
    updateStateFile((state) => {
      for (const [key, value] of Object.entries(compute(state))) {
        if (value === undefined) delete state[key]
        else state[key] = value
      }
      return undefined
    })
  },
  installed: () => {
    resetAvailableVendorsCache()
    return installedEngineIds()
  },
  statuses: detectEngineStatuses,
  integrations: engineIntegrations,
  engineName: engineDisplayName,
  defaultCommand: defaultEngineCommand,
  installSkill: () => installSkillErrors(),
  skillMissing: async () => missingSkillNames(await installedEngineIds()),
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

export function createEngineOps(deps: EngineDeps): OpTable {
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

  return {
    "engines.settings": {
      kind: "read",
      destructive: false,
      wraps: "settings Engines section: registry + detectEngineStatuses + engineIntegrations + state.json switches",
      async run() {
        const state = deps.load()
        const ids = await engineIds(deps, state)
        const [statuses, integrations] = await Promise.all([
          deps.statuses(ids).catch((): readonly EngineStatus[] => []),
          Promise.resolve(deps.integrations(ids)).catch((): readonly EngineIntegration[] => []),
        ])
        const off = strings(state, "disabledEngineIds")
        const custom = strings(state, "customEngineIds")
        const current = effectiveDefault(state, ids, statuses)
        return {
          defaultId: current,
          engines: ids.map((id) => {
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
              install: engineInstallCommand(id) ?? null,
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
              ...(integration?.configIssue ? { configIssue: integration.configIssue } : {}),
              skill: integration?.skillDir ? integration.skillState : "unsupported",
              profilable: Boolean(engineSpec(id).profileConfig),
              profiles: profiles.map(({ name, description }) => ({ name, description: description ?? "" })),
            }
          }),
        }
      },
    },
    "skill.install": {
      kind: "write",
      destructive: true,
      wraps: "installSkillErrors (lib/skill-install.ts), as Settings → Engines Rove agent skill",
      async run() {
        return { error: deps.installSkill() }
      },
    },
    "skill.missing": {
      kind: "read",
      destructive: false,
      wraps: "missingSkillNames (lib/skill-install.ts): runnable engines with no skill copy, for the persistent banner",
      async run() {
        return { engines: await deps.skillMissing() }
      },
    },
    "engine.setEnabled": {
      kind: "write",
      destructive: true,
      wraps: "state.json disabledEngineIds (+ defaultVendor handoff), as Settings → Engines `space`",
      async run(args) {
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
      },
    },
    "engine.setOrder": {
      kind: "write",
      destructive: true,
      wraps: "state.json engineOrder, the order Settings → Engines lists engines in (drag to reorder)",
      async run(args) {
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
      },
    },
    "engine.setDefault": {
      kind: "write",
      destructive: true,
      wraps: "state.json defaultVendor (+ re-enables it), as Settings → Engines `d`",
      async run(args) {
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
      },
    },
    "engine.rename": {
      kind: "write",
      destructive: true,
      wraps: "state.json engineName.<id>, as Settings → Engines `r` (blank clears)",
      async run(args) {
        const state = deps.load()
        const id = listedId(args, await engineIds(deps, state))
        const raw = typeof args.name === "string" ? args.name.trim() : ""
        // biome-ignore lint/suspicious/noControlCharactersInRegex: refusing control characters is the point
        if (raw.length > NAME_MAX || /[\u0000-\u001f\u007f]/.test(raw)) {
          throw new BridgeError("BAD_ARGS", `name must be at most ${NAME_MAX} printable characters`)
        }
        deps.update(() => ({ [`engineName.${id}`]: raw.length > 0 ? raw : undefined }))
        return { id, name: raw.length > 0 ? raw : deps.engineName(id) }
      },
    },
    "engine.setCommand": {
      kind: "write",
      destructive: true,
      wraps: "state.json engineCommand.<id>, as Settings → Engines Enter (blank or the default clears)",
      async run(args) {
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
      },
    },
    "engine.setIcon": {
      kind: "write",
      destructive: true,
      wraps:
        "state.json engineIcon.<id>, a PNG data URL every client draws in place of the engine's icon (blank clears)",
      async run(args) {
        const id = listedId(args, await engineIds(deps, deps.load()))
        const image = typeof args.image === "string" ? args.image : ""
        if (image && (image.length > ICON_MAX || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(image))) {
          throw new BridgeError("BAD_ARGS", `image must be a PNG data URL under ${ICON_MAX} characters`)
        }
        deps.update(() => ({ [`engineIcon.${id}`]: image || undefined }))
        return { id }
      },
    },
    "engine.profile.save": {
      kind: "write",
      destructive: true,
      wraps: "state.json engineProfiles.<name> (vendor + description); env and settings on an existing entry are kept",
      async run(args) {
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
      },
    },
    "engine.profile.remove": {
      kind: "write",
      destructive: true,
      wraps: "state.json engineProfiles.<name>; the profile's directory and its sign-in stay on disk",
      async run(args) {
        const name = profileName(args)
        deps.update((fresh) => {
          const all = rawProfiles(fresh)
          delete all[name]
          return { [ENGINE_PROFILES_STATE_KEY]: Object.keys(all).length > 0 ? all : undefined }
        })
        return { name }
      },
    },
    "engine.reset": {
      kind: "write",
      destructive: true,
      wraps: "state.json engineCommand/engineName/engineProtocol/customEngineIds, as Settings → Engines `x`",
      async run(args) {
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
      },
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
