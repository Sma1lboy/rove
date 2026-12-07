import { createStore, useStore } from "./store.ts"

const KEY = "rove.web.usageMaskNames"
const masked = createStore(localStorage.getItem(KEY) === "1")

export const useMasked = (): boolean => useStore(masked)

export function setMasked(on: boolean): void {
  masked.set(on)
  localStorage.setItem(KEY, on ? "1" : "0")
}
