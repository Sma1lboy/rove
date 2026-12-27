import { setTimeout as sleep } from "node:timers/promises"
import { runOnMachine } from "../discover.ts"
import type { MachineEntry } from "../registry.ts"

const WAKING_VERBS: ReadonlySet<string> = new Set(["send", "tab-new"])
const WAKE_TIMEOUT_MS = 120_000
const ANSWER_WITHIN_MS = 45_000

export async function startSandbox(
  entry: MachineEntry,
  connect: () => Promise<string | null>,
  signal?: AbortSignal,
): Promise<string> {
  const woke = await runOnMachine(entry.alias, entry, "true", { timeoutMs: WAKE_TIMEOUT_MS, wake: true, signal })
  if (woke.exitCode !== 0) {
    throw new Error(
      woke.stderr
        .trim()
        .split("\n")
        .at(-1)
        ?.replace(/^rove: /, "") || "the provider did not answer",
    )
  }
  const deadline = Date.now() + ANSWER_WITHIN_MS
  while (!signal?.aborted && Date.now() < deadline) {
    const socketPath = await connect()
    if (socketPath) return socketPath
    await sleep(500)
  }
  throw new Error("it started, but Rove inside it did not answer")
}

export async function wakeSandbox(
  verb: string | undefined,
  entry: MachineEntry,
  connect: () => Promise<string | null>,
  signal?: AbortSignal,
): Promise<string | null> {
  if (!entry.sandbox || !verb || !WAKING_VERBS.has(verb)) return null
  return startSandbox(entry, connect, signal).catch(() => null)
}
