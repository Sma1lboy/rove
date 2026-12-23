import type { KeyEvent, KeyHandler } from "@opentui/core"
import { flushSync, useRenderer } from "@opentui/react"
import { type CtrlHoldDetector, createCtrlHoldDetector } from "@sma1lboy/rove-client/keys/ctrl-hold.ts"
import {
  type Binding,
  type BindingsConfig,
  type RegisteredBinding,
  armPrefixNow,
  currentPrefixConfiguration,
  dispatchKeyEvent,
  insertRegistration,
  invokeArmedPrefixAction,
  resetPrefixState,
} from "@sma1lboy/rove-client/keys/keymap-dispatch.ts"
import { type BindingReachability, bindingReachability } from "@sma1lboy/rove-client/keys/keymap-reachability.ts"
import { isKittyModifierKeyName } from "@sma1lboy/rove-client/keys/modifier-keys.ts"
import { prefixHudHideDirect, prefixHudShowDirect } from "@sma1lboy/rove-client/keys/prefix-hud.ts"
import { directGuideOptions } from "@sma1lboy/rove-client/keys/shortcut-reveal.ts"
import { profileTick } from "@sma1lboy/rove-core/lib/node/process/render-profile.ts"
import { createContext, useContext, useEffect, useRef, useSyncExternalStore } from "react"
import { capturePaletteActions } from "../../keys/palette-actions"
import { useLatest } from "../lib/use-latest"

export type { Binding, BindingsConfig } from "@sma1lboy/rove-client/keys/keymap-dispatch.ts"

export const ModalScopeContext = createContext<symbol | null>(null)

let nextId = 1
const stack: RegisteredBinding[] = []
let installedRenderer: unknown = null
let installed: KeyHandler | null = null
let listener: ((evt: KeyEvent) => void) | null = null
let releaseListener: ((evt: KeyEvent) => void) | null = null
let ctrlHoldDetector: CtrlHoldDetector | null = null
const supersededRenderers = new WeakSet<object>()

function drawBeforeNextKey(keys: KeyHandler): void {
  const handle = keys.processParsedKey.bind(keys)
  keys.processParsedKey = (key) => flushSync(() => handle(key))
}

function ensureInstalled(renderer: ReturnType<typeof useRenderer>): void {
  if (!renderer) {
    throw new Error("useBindings: no renderer in scope; call inside a component rendered by @opentui/react.")
  }
  if (installedRenderer === renderer) return
  if (supersededRenderers.has(renderer as object)) return
  if (installed && listener) installed.off("keypress", listener)
  if (installed && releaseListener) installed.off("keyrelease", releaseListener)
  ctrlHoldDetector?.cancel()
  if (installedRenderer) supersededRenderers.add(installedRenderer as object)
  stack.length = 0
  resetPrefixState()
  installedRenderer = renderer
  installed = renderer.keyInput
  drawBeforeNextKey(renderer.keyInput)
  ctrlHoldDetector = createCtrlHoldDetector({
    onReveal: () => {
      resetPrefixState()
      const options = directGuideOptions(bindingReachability(stack), currentPrefixConfiguration().key)
      if (options.length > 0) prefixHudShowDirect(options)
    },
    onHide: prefixHudHideDirect,
  })
  listener = (evt: KeyEvent) => {
    profileTick("key")
    if (keyCapture) {
      evt.preventDefault()
      const capture = keyCapture
      if (!isKittyModifierKeyName(evt.name)) flushSync(() => capture(evt))
      return
    }
    ctrlHoldDetector?.keypress(evt)
    dispatchKeyEvent(stack, evt, Date.now(), {
      flushSync,
    })
  }
  releaseListener = (evt: KeyEvent) => ctrlHoldDetector?.keyrelease(evt)
  installed.on("keypress", listener)
  installed.on("keyrelease", releaseListener)
}

let keyCapture: ((evt: KeyEvent) => void) | null = null

export function captureKeys(handler: (evt: KeyEvent) => void): () => void {
  keyCapture = handler
  return () => {
    if (keyCapture === handler) keyCapture = null
  }
}

export function modalActive(): boolean {
  return stack.some((r) => r.modalOwner !== undefined)
}

export function currentBindingReachability(): BindingReachability {
  return bindingReachability(stack)
}

export function armPrefixFromCurrentStack(): boolean {
  return armPrefixNow(stack)
}

export function invokeArmedPrefixActionFromCurrentStack(actionId: string, stroke: string): boolean {
  return invokeArmedPrefixAction(stack, actionId, stroke)
}

let stackVersion = 0
const stackListeners = new Set<() => void>()
function bumpStackVersion(): void {
  prefixHudHideDirect()
  stackVersion++
  for (const listener of stackListeners) listener()
}

const bindingTableSignatures = new WeakMap<readonly Binding[], string>()

function bindingReachabilitySignature(config: BindingsConfig): string {
  let bindings = bindingTableSignatures.get(config.bindings)
  if (bindings === undefined) {
    bindings = config.bindings
      .map((binding) =>
        [
          binding.id ?? "",
          binding.key,
          binding.prefix === true ? "p" : "d",
          binding.passthrough === true ? "i" : "u",
        ].join(":"),
      )
      .join("|")
    bindingTableSignatures.set(config.bindings, bindings)
  }
  return `${config.enabled === false ? "off" : "on"};${config.modal === true ? "modal" : "plain"};${bindings}`
}

export function subscribeBindingStack(listener: () => void): () => void {
  stackListeners.add(listener)
  return () => {
    stackListeners.delete(listener)
  }
}

export function useBindingStackVersion(): number {
  return useSyncExternalStore(
    (onChange) => {
      stackListeners.add(onChange)
      return () => stackListeners.delete(onChange)
    },
    () => stackVersion,
  )
}

export function useBindings(config: () => BindingsConfig, opts?: { modalOwner?: symbol }): void {
  const renderer = useRenderer()
  ensureInstalled(renderer)

  const configRef = useLatest(config)
  const scope = useContext(ModalScopeContext)
  const reachabilitySignature = bindingReachabilitySignature(config())
  const previousReachabilitySignature = useRef(reachabilitySignature)

  useEffect(() => {
    if (previousReachabilitySignature.current === reachabilitySignature) return
    previousReachabilitySignature.current = reachabilitySignature
    bumpStackVersion()
  }, [reachabilitySignature])

  // biome-ignore lint/correctness/useExhaustiveDependencies: mount-once registration; scope/owner tokens are stable for the component's lifetime.
  useEffect(() => {
    if (supersededRenderers.has(renderer as object)) return
    if (opts?.modalOwner !== undefined) resetPrefixState()
    const reg: RegisteredBinding = {
      config: () => configRef.current(),
      id: nextId++,
      modalOwner: opts?.modalOwner,
      modalMember: opts?.modalOwner === undefined ? (scope ?? undefined) : undefined,
    }
    insertRegistration(stack, reg)
    bumpStackVersion()
    return () => {
      const i = stack.findIndex((r) => r.id === reg.id)
      if (i >= 0) stack.splice(i, 1)
      bumpStackVersion()
    }
  }, [])
}

export function pageCloseBindings(cmd: () => void): Binding[] {
  return [
    { key: "escape", cmd },
    { key: "q", cmd },
    { key: "ctrl+c", cmd },
  ]
}

export function currentPaletteActions() {
  return capturePaletteActions(stack)
}
