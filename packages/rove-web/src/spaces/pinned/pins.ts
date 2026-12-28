import { createStore } from "../../store.ts"

const KEY = "rove.web.pinnedSpaces"
const MOST = 200
const MOST_OPEN = 3

export interface Pin {
  readonly space: string
  readonly height?: number
  readonly folded?: true
}
type Pins = Readonly<Record<string, Pin>>

const isPin = (raw: unknown): raw is Pin => {
  const { space, height, folded } = (raw ?? {}) as Record<string, unknown>
  const tall = height === undefined || (typeof height === "number" && height > 0)
  return typeof space === "string" && tall && (folded === undefined || folded === true)
}

function stored(): Pins {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, unknown>
    return Object.fromEntries(Object.entries(raw).filter((entry): entry is [string, Pin] => isPin(entry[1])))
  } catch {
    return {}
  }
}

export const pins = createStore<Pins>(stored())
export const openPins = createStore<readonly string[]>([])
export const shownPin = createStore<string | null>(null)

export function setPin(session: string, pin: Pin | null): void {
  const { [session]: _, ...rest } = { ...pins.get(), ...stored() }
  const next = Object.fromEntries([...Object.entries(rest), ...(pin ? [[session, pin] as const] : [])].slice(-MOST))
  pins.set(next)
  if (!pin) openPins.set(openPins.get().filter((one) => one !== session))
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {}
}

export function showPin(session: string | null): void {
  shownPin.set(session)
  if (session === null || openPins.get()[0] === session) return
  openPins.set([session, ...openPins.get().filter((one) => one !== session)].slice(0, MOST_OPEN))
}
