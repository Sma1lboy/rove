import { readlinkSync } from "node:fs"

export function parseLsofCwds(output: string): Map<number, string> {
  const cwds = new Map<number, string>()
  let pid = 0
  for (const line of output.split("\n")) {
    if (line.startsWith("p")) pid = Number.parseInt(line.slice(1), 10)
    else if (line.startsWith("n") && line.length > 1 && !cwds.has(pid)) cwds.set(pid, line.slice(1))
  }
  return cwds
}

async function lsofCwds(pids: readonly number[]): Promise<string> {
  const proc = Bun.spawn(["lsof", "-a", "-p", pids.join(","), "-d", "cwd", "-Fpn"], {
    stdout: "pipe",
    stderr: "ignore",
  })
  return await new Response(proc.stdout).text()
}

export async function processCwds(pids: readonly number[]): Promise<Map<number, string>> {
  const cwds = new Map<number, string>()
  const rest: number[] = []
  for (const pid of pids) {
    try {
      cwds.set(pid, readlinkSync(`/proc/${pid}/cwd`))
    } catch {
      rest.push(pid)
    }
  }
  if (rest.length === 0 || process.platform === "linux") return cwds
  try {
    for (const [pid, cwd] of parseLsofCwds(await lsofCwds(rest))) cwds.set(pid, cwd)
  } catch {}
  return cwds
}
