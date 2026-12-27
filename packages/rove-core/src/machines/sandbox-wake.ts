import { discoverMachine, learnedFrom, runOnMachine } from "./discover.ts"
import { type MachineEntry, updateMachine } from "./registry.ts"

const WAKING_VERBS: ReadonlySet<string> = new Set(["send", "tab-new"])
const WAKE_TIMEOUT_MS = 120_000

export async function wokenFor(verb: string, entry: MachineEntry, signal?: AbortSignal): Promise<MachineEntry | null> {
  if (!entry.sandbox || !WAKING_VERBS.has(verb)) return null
  const woke = await runOnMachine(entry.alias, entry, "true", { timeoutMs: WAKE_TIMEOUT_MS, wake: true, signal })
  if (woke.exitCode !== 0) return null
  const found = await discoverMachine(entry.alias, entry, { signal })
  if (!found.ok) return null
  const learned = learnedFrom(found)
  updateMachine(entry.alias, learned)
  return { ...entry, ...learned }
}
