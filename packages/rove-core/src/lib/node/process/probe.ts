import { type ChildProcess, spawn } from "node:child_process"

const HOST_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const
const live = new Set<ChildProcess>()

function killProbe(child: ChildProcess): void {
  if (!child.pid || process.platform === "win32") return void child.kill("SIGKILL")
  try {
    process.kill(-child.pid, "SIGKILL")
  } catch {}
}

function killLive(): void {
  for (const child of live) killProbe(child)
}

function onHostSignal(signal: NodeJS.Signals): void {
  killLive()
  unhook()
  if (process.listenerCount(signal) === 0) process.kill(process.pid, signal)
}

function hook(): void {
  unhook()
  process.on("exit", killLive)
  for (const signal of HOST_SIGNALS) process.prependListener(signal, onHostSignal)
}

function unhook(): void {
  process.off("exit", killLive)
  for (const signal of HOST_SIGNALS) process.off(signal, onHostSignal)
}

export function probe(
  bin: string,
  args: readonly string[],
  timeoutMs: number,
): Promise<{ readonly code: number | null; readonly stdout: string }> {
  return new Promise((resolve, reject) => {
    if (live.size === 0) hook()
    const child = spawn(bin, [...args], {
      stdio: ["ignore", "pipe", "ignore"],
      detached: process.platform !== "win32",
      windowsHide: true,
    })
    live.add(child)
    const timer = setTimeout(() => killProbe(child), timeoutMs)
    let stdout = ""
    child.stdout.setEncoding("utf8")
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk
    })
    const settle = (): void => {
      clearTimeout(timer)
      if (live.delete(child) && live.size === 0) unhook()
    }
    child.once("error", (error) => {
      settle()
      reject(error)
    })
    child.once("close", (code) => {
      settle()
      resolve({ code, stdout })
    })
  })
}
