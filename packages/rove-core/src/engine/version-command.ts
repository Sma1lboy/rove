import { spawn } from "node:child_process"

const VERSION_PROBE_MS = 3000
const MAX_OUTPUT = 4096

export type VersionRunner = (bin: string, args: readonly string[]) => Promise<string | null>

export function parseVersionOutput(output: string): string | null {
  return /\b\d+(?:\.\d+)+(?:-[0-9A-Za-z.]+)?\b/.exec(output)?.[0] ?? null
}

export const runVersionCommand: VersionRunner = (bin, args) =>
  new Promise((resolve) => {
    let out = ""
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(bin, [...args], { stdio: ["ignore", "pipe", "ignore"] })
    } catch {
      return resolve(null)
    }
    const timer = setTimeout(() => child.kill("SIGKILL"), VERSION_PROBE_MS)
    child.stdout?.on("data", (b: Buffer) => {
      if (out.length < MAX_OUTPUT) out += b.toString()
    })
    child.on("error", () => {
      clearTimeout(timer)
      resolve(null)
    })
    child.on("close", (code) => {
      clearTimeout(timer)
      resolve(code === 0 ? out : null)
    })
  })
