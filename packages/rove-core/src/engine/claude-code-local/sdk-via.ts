import { spawn } from "node:child_process"
import type { SpawnOptions, SpawnedProcess } from "@anthropic-ai/claude-agent-sdk"

export function spawnThrough(via: string, onStderr: (text: string) => void): (o: SpawnOptions) => SpawnedProcess {
  return (o) => {
    const child = spawn(process.env.SHELL || "/bin/sh", ["-ilc", `${via} "$@"`, "rove", ...o.args], {
      cwd: o.cwd,
      env: o.env as NodeJS.ProcessEnv,
      signal: o.signal,
      stdio: ["pipe", "pipe", "pipe"],
      detached: true,
    })
    const stop = (): void => {
      if (child.pid && child.exitCode === null) {
        try {
          process.kill(-child.pid, "SIGTERM")
        } catch {}
      }
    }
    process.once("exit", stop)
    child.once("exit", () => process.off("exit", stop))
    child.stderr.setEncoding("utf8").on("data", onStderr)
    return child
  }
}
