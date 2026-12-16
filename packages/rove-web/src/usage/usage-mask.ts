import type { BridgeClient } from "../bridge.ts"
import { prefsStore, savePref, setPref } from "../settings/prefs.ts"
import { createStore, useStore } from "../store.ts"

const KEY = "rove.web.usageMaskNames"

const readLocal = (): boolean => (typeof localStorage !== "undefined" ? localStorage.getItem(KEY) === "1" : false)
const writeLocal = (on: boolean): void => {
  if (typeof localStorage !== "undefined") localStorage.setItem(KEY, on ? "1" : "0")
}

const initial = (): boolean => {
  const state = prefsStore.get()
  return state.loaded ? state.prefs.usageMaskNames : readLocal()
}

const masked = createStore(initial())

function show(next: boolean): void {
  if (next === masked.get()) return
  masked.set(next)
  writeLocal(next)
}

prefsStore.subscribe(() => {
  const { loaded, prefs } = prefsStore.get()
  if (loaded) show(prefs.usageMaskNames)
})

if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) show(e.newValue === "1")
  })
}

export const useMasked = (): boolean => useStore(masked)

export function setMasked(on: boolean, client?: BridgeClient): void {
  show(on)
  if (client) void setPref(client, "usageMaskNames", on)
  else savePref("usageMaskNames", on)
}
