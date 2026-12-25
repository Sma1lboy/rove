import { clock } from "../lib/when.ts"

const KEY = "rove.relay.spent"
const SPENT = 4429
const today = (): string => new Date().toISOString().slice(0, 10)

export const relayResetsAt = (): string => clock(new Date().setUTCHours(24, 0, 0, 0))

export function noteRelayClosed(code: string, closedWith: number | null): void {
  if (closedWith !== SPENT) return
  sessionStorage.setItem(KEY, today())
  localStorage.setItem(KEY, `${today()} ${code}`)
}

export function noteRelayOpen(): void {
  sessionStorage.removeItem(KEY)
  localStorage.removeItem(KEY)
}

export const relaySpent = (code?: string): boolean =>
  code ? localStorage.getItem(KEY) === `${today()} ${code}` : sessionStorage.getItem(KEY) === today()
