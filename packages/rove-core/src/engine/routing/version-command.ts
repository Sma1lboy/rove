import { probe } from "@sma1lboy/rove-core/lib/node/process/probe.ts"

const VERSION_PROBE_MS = 3000

export type VersionRunner = (bin: string, args: readonly string[]) => Promise<string | null>

export function parseVersionOutput(output: string): string | null {
  return /\b\d+(?:\.\d+)+(?:-[0-9A-Za-z.]+)?\b/.exec(output)?.[0] ?? null
}

export const runVersionCommand: VersionRunner = async (bin, args) => {
  const result = await probe(bin, args, VERSION_PROBE_MS).catch(() => null)
  return result?.code === 0 ? result.stdout : null
}
