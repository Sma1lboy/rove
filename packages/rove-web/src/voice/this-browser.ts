import { isTouch } from "../keys/key-hints.ts"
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

const MIC_KEY = "rove.mic"

function readMic(): string {
  try {
    return localStorage.getItem(MIC_KEY) ?? ""
  } catch {
    return ""
  }
}

export const browserMic = createStore<string>(readMic())

export function setBrowserMic(deviceId: string): void {
  try {
    if (deviceId) localStorage.setItem(MIC_KEY, deviceId)
    else localStorage.removeItem(MIC_KEY)
  } catch {}
  browserMic.set(deviceId)
}
