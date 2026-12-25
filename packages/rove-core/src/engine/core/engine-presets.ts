import { randomUUID } from "node:crypto"
import { getCustomEngineIds, getPersistedString } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { BUILTIN_VENDORS, type VendorId, isBuiltinVendor } from "@sma1lboy/rove-core/types/vendor.ts"
import { ACP_PROTOCOL } from "../adapters/acp-local/adapter.ts"
import { HEADLESS_SUBCOMMAND } from "../headless/live.ts"
import { vendorFromArgv } from "../session/foreground.ts"
import {
  defaultEngineCommand,
  engineCommandKey,
  engineDisplayName,
  interactiveEngineCommand,
  parseEngineCommand,
  withEngineEffort,
  withEngineHostedArgs,
  withEngineModel,
} from "../session/interactive-command.ts"
import {
  acceptsPinnedSession,
  acceptsSessionFork,
  forkSessionArgvFor,
  pinSessionArgv,
  resumeSessionArgv,
} from "../session/session-identity.ts"
import { type EngineSpec, engineSpec, isContribEngine, nearestEffort } from "./engine-spec.ts"
import { MAGPIE_ENGINE } from "./magpie.ts"

export const GENERIC_PROTOCOL = "generic" as const

export const ENGINE_PROTOCOLS: readonly VendorId[] = [...BUILTIN_VENDORS, ACP_PROTOCOL]

export function engineProtocolKey(id: string): string {
  return `engineProtocol.${id}`
}

export function getEngineProtocol(id: string): VendorId | undefined {
  if (isBuiltinVendor(id) || isContribEngine(id)) return id
  const raw = getPersistedString(engineProtocolKey(id))?.trim()
  if (raw && ENGINE_PROTOCOLS.includes(raw)) return raw
  return id === MAGPIE_ENGINE && !getCustomEngineIds().includes(id) ? "claude" : undefined
}

function isPresetId(id: string): boolean {
  return isBuiltinVendor(id) || isContribEngine(id) || getCustomEngineIds().includes(id)
}

export function listPresetIds(): readonly string[] {
  return [...new Set([...BUILTIN_VENDORS, ...getCustomEngineIds()])]
}

export interface EnginePreset {
  readonly id: string
  readonly name: string
  readonly command: string
  readonly protocol: VendorId
  readonly builtin: boolean
}

export function describePreset(id: string): EnginePreset {
  const override = getPersistedString(engineCommandKey(id))?.trim()
  const command = override || defaultEngineCommand(id).join(" ")
  return {
    id,
    name: engineDisplayName(id),
    command,
    protocol: getEngineProtocol(id) ?? GENERIC_PROTOCOL,
    builtin: isBuiltinVendor(id),
  }
}

export function listEnginePresets(): readonly EnginePreset[] {
  return listPresetIds().map(describePreset)
}

export function resolveCommandProtocol(command: string | undefined): VendorId {
  const trimmed = command?.trim()
  if (!trimmed) return GENERIC_PROTOCOL
  if (isPresetId(trimmed)) return getEngineProtocol(trimmed) ?? GENERIC_PROTOCOL
  const words = parseEngineCommand(trimmed)
  const at = words.findIndex((word) => word === HEADLESS_SUBCOMMAND)
  if (at >= 0 && words[at + 1]) return getEngineProtocol(words[at + 1] as string) ?? (words[at + 1] as VendorId)
  const fromArgv = vendorFromArgv(trimmed)
  if (fromArgv) return fromArgv
  const argv0 = parseEngineCommand(trimmed)[0]
  if (argv0) {
    for (const id of getCustomEngineIds()) {
      const preset = getPersistedString(engineCommandKey(id))?.trim()
      if (preset && parseEngineCommand(preset)[0] === argv0) return getEngineProtocol(id) ?? GENERIC_PROTOCOL
    }
  }
  return GENERIC_PROTOCOL
}

export interface EngineLaunchSpec {
  readonly command?: string
  readonly vendor?: VendorId
  readonly effort?: string
  readonly model?: string
}

export function engineLaunchArgv(spec: EngineLaunchSpec): readonly string[] {
  const command = spec.command?.trim()
  if (!command) return interactiveEngineCommand(spec.vendor, spec.effort, spec.model)
  const vendor = (isPresetId(command) ? getEngineProtocol(command) : undefined) ?? resolveCommandProtocol(command)
  const written = commandBaseArgv(command)
  const base = written && withoutReplacedPins(written, vendor, spec)
  if (!base) return interactiveEngineCommand(spec.vendor, spec.effort, spec.model)
  return withEngineHostedArgs(withEngineModel(withEngineEffort(base, vendor, spec.effort), vendor, spec.model), vendor)
}

function commandBaseArgv(command: string): readonly string[] | null {
  if (isPresetId(command)) return presetBaseArgv(command)
  const argv = parseEngineCommand(command)
  return argv.length > 0 ? argv : null
}

function pinWord(spec: EngineSpec, pin: "model" | "effort"): (word: string) => boolean {
  const probe = "PIN"
  const argv = (pin === "model" ? spec.modelArgv : spec.effortArgv)?.([], probe) ?? []
  const at = argv.findIndex((word) => word.endsWith(probe))
  const key = argv[at] === probe ? argv[at - 1] : argv[at]?.slice(0, -`=${probe}`.length)
  return (word) =>
    (key !== undefined && (word === key || word.startsWith(`${key}=`))) ||
    (spec.ownPinArg?.test(word) === true && word.includes("reasoning_effort") === (pin === "effort"))
}

function withoutPin(argv: readonly string[], isPin: (word: string) => boolean): readonly string[] {
  return argv.filter((word, i) => {
    const [before, after] = [argv[i - 1] ?? "", argv[i + 1] ?? ""]
    const takesNext = (flag: string) => /^(-\w|--[\w-]+)$/.test(flag) && isPin(flag)
    const holdsPin = /^(-c|--config)$/.test(word) && isPin(after)
    return !(isPin(word) || takesNext(before) || holdsPin)
  })
}

function withoutReplacedPins(argv: readonly string[], vendor: VendorId, pick: EngineLaunchSpec): readonly string[] {
  const spec = engineSpec(vendor)
  const effort = spec.effortLevels?.includes(pick.effort?.trim() ?? "")
    ? withoutPin(argv, pinWord(spec, "effort"))
    : argv
  return pick.model?.trim() && spec.modelArgv ? withoutPin(effort, pinWord(spec, "model")) : effort
}

export function commandSetsPins(command: string): boolean {
  const spec = engineSpec(resolveCommandProtocol(command))
  const [model, effort] = [pinWord(spec, "model"), pinWord(spec, "effort")]
  return (commandBaseArgv(command.trim()) ?? []).some((word) => model(word) || effort(word))
}

export interface EnginePinSource {
  readonly vendor?: VendorId
  readonly command?: string
  readonly model?: string
  readonly modelEffort?: string
}

export function inheritedPins(
  parent: EnginePinSource,
  pick: { readonly vendor?: VendorId; readonly command?: string },
): { readonly model?: string; readonly modelEffort?: string } {
  const picked = pick.command?.trim()
  const command = picked || pick.vendor
  if (command && command !== (parent.command?.trim() || parent.vendor) && commandSetsPins(command)) return {}
  const from = sessionProtocol(parent.vendor)
  const to = pick.vendor ? sessionProtocol(pick.vendor) : picked ? resolveCommandProtocol(picked) : from
  return { model: to === from ? parent.model : undefined, modelEffort: nearestEffort(to, parent.modelEffort) }
}

function presetBaseArgv(id: string): readonly string[] | null {
  const override = getPersistedString(engineCommandKey(id))?.trim()
  if (override) {
    const argv = parseEngineCommand(override)
    if (argv.length > 0) return argv
  }
  return defaultEngineCommand(id)
}

export function sessionProtocol(vendor: VendorId | undefined): VendorId {
  const id = vendor?.trim()
  if (!id) return "claude"
  return getEngineProtocol(id) ?? id
}

export function protocolSpec(vendor: VendorId | undefined): EngineSpec {
  return engineSpec(sessionProtocol(vendor))
}

export function withPinnedSessionId(
  argv: readonly string[],
  vendor: VendorId | undefined,
  newId: () => string = randomUUID,
): { argv: readonly string[]; sessionId: string | null } {
  const identity = protocolSpec(vendor).sessionIdentity
  if (!acceptsPinnedSession(identity, argv)) return { argv, sessionId: null }
  const sessionId = newId()
  return { argv: pinSessionArgv(identity, argv, sessionId), sessionId }
}

export function engineResumeArgv(
  base: readonly string[],
  vendor: VendorId | undefined,
  sessionId: string,
): readonly string[] | null {
  return resumeSessionArgv(protocolSpec(vendor).sessionIdentity, base, sessionId)
}

export function engineCanFork(vendor: VendorId | undefined): boolean {
  return acceptsSessionFork(protocolSpec(vendor).sessionIdentity)
}

export function engineForkArgv(
  base: readonly string[],
  vendor: VendorId | undefined,
  sourceId: string,
  newId?: string | null,
): readonly string[] | null {
  return forkSessionArgvFor(protocolSpec(vendor).sessionIdentity, base, sourceId, newId)
}
