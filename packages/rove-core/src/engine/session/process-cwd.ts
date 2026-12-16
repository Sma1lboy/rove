import { readlinkSync } from "node:fs"

export function parseLsofCwd(output: string): string | null {
  for (const line of output.split("\n")) {
    if (line.startsWith("n") && line.length > 1) return line.slice(1)
  }
  return null
}

export type LsofCwd = (pid: number) => Promise<string>

const lsofCwd: LsofCwd = async (pid) => {
  const proc = Bun.spawn(["lsof", "-a", "-p", String(pid), "-d", "cwd", "-Fn"], {
    stdout: "pipe",
    stderr: "ignore",
  })
  return await new Response(proc.stdout).text()
}

export async function processCwd(pid: number, lsof: LsofCwd = lsofCwd): Promise<string | null> {
  if (!Number.isInteger(pid) || pid <= 0) return null
  try {
    return readlinkSync(`/proc/${pid}/cwd`)
  } catch {}
  try {
    return parseLsofCwd(await lsof(pid))
  } catch {
    return null
  }
}
