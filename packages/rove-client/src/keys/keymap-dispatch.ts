import { isDev } from "@sma1lboy/rove-core/env.ts"
import type { KeyEvent } from "./key-event"
import { matchKey } from "./keymap-match"
import { inputPassthroughReachable, prefixReachable, scanReachability } from "./keymap-reachability"
import { isKittyModifierKeyName } from "./modifier-keys"
import { type PrefixHudOption, prefixHudPush, prefixHudSetArmed } from "./prefix-hud"

export { matchKey } from "./keymap-match"

export type PrefixAction = Readonly<{ run: () => void }>

export function prefixAction(run: () => void): PrefixAction {
  return { run }
}

export type Binding = {
  key: string
  prefix?: boolean
  passthrough?: boolean
  yieldToPassthrough?: boolean
  id?: string
  cmd(event: KeyEvent, slot?: number): void
  action?: PrefixAction
  slot?: number
}

export type BindingsConfig = {
  enabled?: boolean
  modal?: boolean
  bindings: Binding[]
}

export type RegisteredBinding = {
  config: () => BindingsConfig
  id: number
  modalOwner?: symbol
  modalMember?: symbol
}

export function insertRegistration(stack: RegisteredBinding[], reg: RegisteredBinding): void {
  if (reg.modalOwner !== undefined) {
    const firstMember = stack.findIndex((r) => r.modalMember === reg.modalOwner)
    if (firstMember >= 0) {
      stack.splice(firstMember, 0, reg)
      return
    }
  }
  stack.push(reg)
}

let dispatching = false

export type PrefixConfiguration = {
  key: string | null
  extraKeys?: readonly string[] | undefined
  timeoutMs: number
}

export const DEFAULT_PREFIX_CONFIGURATION: Readonly<PrefixConfiguration> = { key: "ctrl+a", timeoutMs: 5000 }

let prefixConfiguration: PrefixConfiguration = { ...DEFAULT_PREFIX_CONFIGURATION }
let prefixArmedAt: number | null = null
let prefixArmedKey = ""
let prefixArmedOnPassthrough = false
let prefixArmedOptions: readonly PrefixHudOption[] = []
let prefixTimer: ReturnType<typeof setTimeout> | null = null

export function configurePrefix(next: PrefixConfiguration): void {
  prefixConfiguration = { ...next }
  resetPrefixState()
}

export function resetPrefixConfiguration(): void {
  prefixConfiguration = { ...DEFAULT_PREFIX_CONFIGURATION }
  resetPrefixState()
}

export function currentPrefixConfiguration(): Readonly<PrefixConfiguration> {
  return prefixConfiguration
}

export function prefixFirstStrokes(config: Readonly<PrefixConfiguration> = prefixConfiguration): string[] {
  if (config.key === null) return []
  return [config.key, ...(config.extraKeys ?? [])]
}

export function resetPrefixState(): void {
  if (prefixTimer !== null) clearTimeout(prefixTimer)
  prefixTimer = null
  prefixArmedAt = null
  prefixArmedOnPassthrough = false
  prefixArmedOptions = []
  prefixHudSetArmed(false)
}

function armPrefix(
  now: number,
  options: readonly PrefixHudOption[],
  inputPassthrough: boolean,
  armedKey: string = prefixConfiguration.key ?? "",
): void {
  resetPrefixState()
  prefixArmedAt = now
  prefixArmedKey = armedKey
  prefixArmedOnPassthrough = inputPassthrough
  prefixArmedOptions = options.slice()
  prefixTimer = setTimeout(resetPrefixState, prefixConfiguration.timeoutMs)
  prefixHudSetArmed(true, options, now)
}

export function armPrefixNow(snapshot: readonly RegisteredBinding[], now: number = Date.now()): boolean {
  if (prefixConfiguration.key === null) return false
  const reach = scanReachability(snapshot)
  if (!reach.prefixReachable) return false
  armPrefix(now, reach.prefixOptions, reach.inputPassthrough)
  return true
}

export function invokeArmedPrefixAction(
  bindingStack: readonly RegisteredBinding[],
  actionId: string,
  stroke: string,
  now: number = Date.now(),
): boolean {
  if (dispatching || prefixArmedAt === null) return false
  const snapshot = bindingStack.slice()
  const armedPrefixKey = prefixArmedKey
  const validOption = prefixArmedOptions.some((option) => option.action === actionId && option.stroke === stroke)
  const expired = now - prefixArmedAt > prefixConfiguration.timeoutMs
  const crossedBoundary = inputPassthroughReachable(snapshot) !== prefixArmedOnPassthrough

  if (!validOption || expired || crossedBoundary) {
    resetPrefixState()
    return false
  }

  let hit: Binding | null = null
  for (let i = snapshot.length - 1; i >= 0; i--) {
    const reg = snapshot[i]
    if (!reg) continue
    const cfg = reg.config()
    if (cfg.enabled === false) continue
    const candidate = cfg.bindings.find((binding) => binding.prefix === true && binding.key === stroke)
    if (candidate) {
      if (candidate.id === actionId) hit = candidate
      break
    }
    if (cfg.modal) break
  }

  if (!hit?.action) {
    resetPrefixState()
    return false
  }

  resetPrefixState()
  dispatching = true
  try {
    hit.action.run()
    prefixHudPush({ prefixKey: armedPrefixKey, stroke, action: actionId, at: now })
    return true
  } finally {
    dispatching = false
  }
}

const shadowWarned = new Set<string>()

function warnShadowedMatch(
  snapshot: readonly RegisteredBinding[],
  hitIndex: number,
  candidates: string[],
  prefix: boolean,
): void {
  for (let j = hitIndex - 1; j >= 0; j--) {
    const cfg = snapshot[j]?.config()
    if (!cfg || cfg.enabled === false) continue
    const shadowed = cfg.bindings.find((b) => Boolean(b.prefix) === prefix && candidates.includes(b.key))
    if (shadowed) {
      if (!shadowWarned.has(shadowed.key)) {
        shadowWarned.add(shadowed.key)
        console.error(
          `[rove keymap] "${shadowed.key}" matched two ENABLED bindings — the lower one is shadowed by LIFO order. Gate one of them off (see tui-react/lib/keymap.ts header).`,
        )
      }
      return
    }
    if (cfg.modal) return
  }
}

function dispatchMode(
  snapshot: readonly RegisteredBinding[],
  evt: KeyEvent,
  candidates: string[],
  mode: "prefix" | "direct" | "passthrough",
  runCmd: (cmd: () => void) => void,
): Binding | null {
  for (let i = snapshot.length - 1; i >= 0; i--) {
    const reg = snapshot[i]
    if (!reg) continue
    const cfg = reg.config()
    if (cfg.enabled === false) continue
    let hit: Binding | undefined
    for (const candidate of candidates) {
      hit = cfg.bindings.find((binding) => {
        if (binding.key !== candidate) return false
        if (mode === "passthrough") return binding.passthrough
        return Boolean(binding.prefix) === (mode === "prefix")
      })
      if (hit) break
    }
    if (hit) {
      if (hit.yieldToPassthrough && inputPassthroughReachable(snapshot)) continue
      if (!cfg.modal && mode !== "passthrough" && isDev()) warnShadowedMatch(snapshot, i, candidates, mode === "prefix")
      runCmd(() => hit!.cmd(evt, hit!.slot))
      return hit
    }
    if (cfg.modal) return null
  }
  return null
}

export function dispatchKeyEvent(
  bindingStack: readonly RegisteredBinding[],
  evt: {
    defaultPrevented: boolean
    preventDefault(): void
    name?: string
    raw?: string
    ctrl?: boolean
    meta?: boolean
    option?: boolean
    shift?: boolean
  },
  now = Date.now(),
  opts?: { flushSync?: (fn: () => void) => void },
): boolean {
  if (evt.defaultPrevented || dispatching) return false
  if (isKittyModifierKeyName(evt.name)) {
    evt.preventDefault()
    return true
  }
  const snapshot = bindingStack.slice()
  const candidates = matchKey(evt as KeyEvent)
  const runCmd = opts?.flushSync ?? ((fn) => fn())
  dispatching = true
  try {
    if (prefixArmedAt !== null && inputPassthroughReachable(snapshot) !== prefixArmedOnPassthrough) {
      resetPrefixState()
    }
    if (prefixArmedAt !== null) {
      const armedPrefixKey = prefixArmedKey
      const expired = now - prefixArmedAt > prefixConfiguration.timeoutMs
      prefixArmedAt = null
      if (expired) {
        resetPrefixState()
      } else {
        if (candidates.includes("escape")) {
          resetPrefixState()
          evt.preventDefault()
          return true
        }
        resetPrefixState()
        const hit = dispatchMode(snapshot, evt as KeyEvent, candidates, "prefix", runCmd)
        if (hit) {
          prefixHudPush({ prefixKey: armedPrefixKey, stroke: candidates[0] ?? "", action: hit.id ?? hit.key, at: now })
        } else if (candidates.includes(armedPrefixKey)) {
          dispatchMode(snapshot, evt as KeyEvent, candidates, "passthrough", runCmd)
        }
        evt.preventDefault()
        return true
      }
    }

    const firstStroke = prefixFirstStrokes().find((key) => candidates.includes(key))
    if (firstStroke !== undefined) {
      if (prefixReachable(snapshot)) {
        const reach = scanReachability(snapshot)
        armPrefix(now, reach.prefixOptions, reach.inputPassthrough, firstStroke)
        evt.preventDefault()
        return true
      }
    }

    const direct = dispatchMode(snapshot, evt as KeyEvent, candidates, "direct", runCmd)
    if (direct) {
      if (direct.id && direct.key.includes("+") && !direct.key.startsWith("shift+")) {
        prefixHudPush({ prefixKey: "", stroke: direct.key, action: direct.id ?? direct.key, at: now })
      }
      evt.preventDefault()
      return true
    }
    return false
  } finally {
    dispatching = false
  }
}
