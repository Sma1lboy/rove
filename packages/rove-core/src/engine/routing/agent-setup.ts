import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { readModManifest } from "@sma1lboy/rove-daemon/mods/manifest.ts"
import { loadModRegistry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { bundledSkillDir, removeSkillTree } from "../../lib/node/skill-copy.ts"
import { engineSkillDir, installSkill, readSkillCopy, skillTargets } from "../../lib/node/skill-install.ts"
import { loadStateFile, updateStateFile } from "../../state/store.ts"
import { engineEntry, identifiableEngineIds } from "../core/registry.ts"
import { stateDirIsDefault } from "../core/vendor-home.ts"
import { createEngineHookAdapter } from "../hooks/hook-adapter.ts"
import { hookConfigIssues } from "../hooks/hook-config-check.ts"
import { availableEngineIds, installedEngineIds } from "./account-detect.ts"
import type { AgentSetUp } from "./engine-health.ts"
import { type HookInstallState, installedHookState } from "./integration-status.ts"

const AGENT_SETUP_KEY = "agentSetup"

const NO_NEW = "*"

type Told = true | string

interface Part {
  readonly key: string
  readonly file: string
  state(): HookInstallState
  put(): Promise<string | null>
  takeOut(): Promise<void>
}

const told = (): Readonly<Record<string, unknown>> => {
  const raw = loadStateFile()[AGENT_SETUP_KEY]
  return isObject(raw) ? raw : {}
}

function tell(changes: Readonly<Record<string, Told | undefined>>): void {
  const now = told()
  if (Object.entries(changes).every(([key, value]) => now[key] === value)) return
  updateStateFile((state) => {
    const next = { ...(isObject(state[AGENT_SETUP_KEY]) ? state[AGENT_SETUP_KEY] : {}), ...changes }
    state[AGENT_SETUP_KEY] = Object.fromEntries(Object.entries(next).filter(([, value]) => value !== undefined))
    return undefined
  })
}

function hooksPart(vendor: VendorId): Part | null {
  const adapter = createEngineHookAdapter(vendor)
  const file = adapter.supportsHooks() ? adapter.globalSettingsPath() : ""
  if (!file) return null
  return {
    key: `${vendor}:hooks:${file}`,
    file,
    state: () => installedHookState(adapter),
    async put() {
      try {
        const outcome = await adapter.installActivityHooks(file, { toolEvents: modsWantToolEvents(), quiet: true })
        if (!outcome.ok) return outcome.reason
        await adapter.removeWorktreeWatchHook(file)
        return null
      } catch (err) {
        return errorMessage(err)
      }
    },
    takeOut: () => adapter.removeActivityHooks(file),
  }
}

function skillPart(vendor: VendorId): Part | null {
  const dir = engineSkillDir(vendor)
  if (!dir) return null
  return {
    key: `${vendor}:skill:${dir}`,
    file: dir,
    state: () => readSkillCopy(dir).state,
    async put() {
      try {
        return installSkill(skillTargets([vendor]))[0]?.error ?? null
      } catch (err) {
        return errorMessage(err)
      }
    },
    async takeOut() {
      const source = bundledSkillDir()
      if (source) removeSkillTree(source, dir)
    },
  }
}

const PARTS = [hooksPart, skillPart] as const

async function putIn(part: Part): Promise<void> {
  const error = await part.put()
  if (error !== null) tell({ [part.key]: error })
  else if (part.state() !== "not-installed") tell({ [part.key]: true })
}

const carriedByPlugin = (vendor: VendorId) => createEngineHookAdapter(vendor).externallyManagedHooks?.()

function forget(vendor: VendorId): void {
  tell(
    Object.fromEntries(
      Object.entries(told()).flatMap(([key, value]) =>
        value === true && key.startsWith(`${vendor}:`) ? [[key, undefined]] : [],
      ),
    ),
  )
}

export async function keepAgentsSetUp(opts: { readonly refresh: boolean }): Promise<string[]> {
  if (!stateDirIsDefault()) return []
  const notices: string[] = []
  const offered = new Set(await availableEngineIds())
  for (const vendor of identifiableEngineIds()) {
    try {
      const plugin = await carriedByPlugin(vendor)
      if (plugin?.notice) notices.push(plugin.notice)
      if (plugin || (engineEntry(vendor).skillsDir && !engineSkillDir(vendor))) forget(vendor)
      if (plugin) continue
      for (const make of PARTS) {
        const part = make(vendor)
        if (!part) continue
        const state = part.state()
        if (state === "not-installed") {
          const notes = told()
          if (offered.has(vendor) && notes[part.key] !== true && notes[NO_NEW] !== true) await putIn(part)
        } else if (opts.refresh && (state === "outdated" || make === hooksPart)) await putIn(part)
        else tell({ [part.key]: true })
      }
    } catch (err) {
      notices.push(`${vendor}: ${errorMessage(err)}`)
    }
  }
  return notices
}

export async function setUpAgent(vendor: VendorId): Promise<void> {
  tell({ [NO_NEW]: undefined })
  if (await carriedByPlugin(vendor)) return
  for (const make of PARTS) {
    const part = make(vendor)
    if (part) await putIn(part)
  }
}

export async function takeAgentOut(vendor: VendorId): Promise<void> {
  for (const make of PARTS) {
    const part = make(vendor)
    if (!part) continue
    tell({ [part.key]: true })
    if (part.state() !== "not-installed") await part.takeOut()
  }
}

const isThere = (vendor: VendorId): boolean =>
  PARTS.some((make) => (make(vendor)?.state() ?? "not-installed") !== "not-installed")

async function forEveryAgent(run: (vendor: VendorId) => Promise<void>, found: readonly VendorId[]): Promise<void> {
  for (const vendor of identifiableEngineIds()) {
    if (found.includes(vendor) || isThere(vendor)) await run(vendor)
  }
}

export async function setUpEveryAgent(): Promise<void> {
  tell({ [NO_NEW]: undefined })
  await forEveryAgent(setUpAgent, await availableEngineIds())
}

export async function takeEveryAgentOut(): Promise<string[]> {
  tell({ [NO_NEW]: true })
  await forEveryAgent((vendor) => takeAgentOut(vendor).catch(() => {}), await installedEngineIds())
  return identifiableEngineIds().flatMap((vendor) =>
    PARTS.flatMap((make) => {
      const part = make(vendor)
      return part && part.state() !== "not-installed" ? [part.file] : []
    }),
  )
}

export async function agentSetUp(vendor: VendorId): Promise<AgentSetUp> {
  if (await carriedByPlugin(vendor)) return { state: "none" }
  const parts = PARTS.flatMap((make) => make(vendor) ?? [])
  if (parts.length === 0) return { state: "none" }
  const notes = told()
  for (const { file, key, state } of parts) {
    if (notes[key] === true && state() === "not-installed") continue
    const unreadable = hookConfigIssues().find((issue) => issue.file === file)?.reason
    const reason = unreadable ?? (state() === "installed" ? undefined : notes[key])
    if (typeof reason === "string") return { state: "failed", file, unreadable: unreadable !== undefined, reason }
  }
  const missing = parts.filter((part) => part.state() === "not-installed")
  if (missing.length === 0) return { state: "in" }
  return { state: notes[NO_NEW] === true || missing.some((part) => notes[part.key] === true) ? "out" : "waiting" }
}

export function modsWantToolEvents(): boolean {
  try {
    for (const entry of loadModRegistry().mods) {
      if (!entry.enabled) continue
      try {
        if (readModManifest(entry.root).manifest.events.some((e) => e.on.startsWith("tool."))) return true
      } catch {}
    }
  } catch {}
  return false
}
