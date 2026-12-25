import { execFileSync, spawn } from "node:child_process"
import type { WorkerMessage, WorkerOrder } from "../contracts/workflow-contracts.ts"
import { isProcessAlive } from "../infra/process-alive.ts"

export interface WorkerLink {
  readonly pid: number | undefined
  tell(order: WorkerOrder): void
  kill(): void
}

function killGroup(pid: number): void {
  try {
    process.kill(process.platform === "win32" ? pid : -pid, "SIGKILL")
  } catch {}
}

export function startWorker(
  argv: readonly string[],
  cwd: string,
  on: {
    readonly message: (message: WorkerMessage) => void
    readonly output: (text: string) => void
    readonly gone: (why: string) => void
  },
): WorkerLink {
  const [command = "", ...args] = argv
  const child = spawn(command, args, {
    cwd,
    detached: process.platform !== "win32",
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  })
  let over = false
  const gone = (why: string): void => {
    if (over) return
    over = true
    on.gone(why)
  }
  child.on("message", (message) => {
    if (!over) on.message(message as WorkerMessage)
  })
  for (const stream of [child.stdout, child.stderr]) {
    stream?.setEncoding("utf8")
    stream?.on("data", (text: string) => {
      if (!over) on.output(text)
    })
  }
  child.on("error", (err) => gone(err.message))
  child.on("exit", (code, signal) => gone(signal ? `it was ended by ${signal}` : `it exited with code ${code}`))
  return {
    pid: child.pid,
    tell(order) {
      if (!over && child.connected) child.send(order, () => {})
    },
    kill() {
      over = true
      if (child.pid !== undefined) killGroup(child.pid)
    },
  }
}

export function killLeftoverWorker(pid: number, runId: string): void {
  if (process.platform === "win32" || !isProcessAlive(pid)) return
  let command: string
  try {
    command = execFileSync("ps", ["-o", "command=", "-p", String(pid)], { encoding: "utf8" })
  } catch {
    return
  }
  if (command.includes(runId)) killGroup(pid)
}
