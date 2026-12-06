import { isTouch } from "../key-hints.ts"
import { createStore } from "../store.ts"

export type BrowserDictation = "auto" | "on" | "off"

const KEY = "rove.dictation"

function read(): BrowserDictation {
  try {
    const saved = localStorage.getItem(KEY)
    return saved === "on" || saved === "off" ? saved : "auto"
  } catch {
    return "auto"
  }
}

export const browserDictation = createStore<BrowserDictation>(read())

export function setBrowserDictation(next: BrowserDictation): void {
  try {
    localStorage.setItem(KEY, next)
  } catch {}
  browserDictation.set(next)
}

export const canRecord = (): boolean =>
  typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function"

export const voiceTouch = (): boolean => browserDictation.get() !== "on" && isTouch()
