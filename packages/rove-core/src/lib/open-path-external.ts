import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { platform } from "node:os"
import { dirname } from "node:path"
import type { Readable } from "node:stream"
import { spawnDetached } from "./spawn-detached"

type EventedChild = {
  readonly stdout?: Readable | null
  on(event: "error", listener: (err: Error) => void): void
  on(event: "close", listener: (code: number | null) => void): void
  unref(): void
}

export function openExternally(absPath: string): void {
  if (!absPath) return
  const plat = platform()
  if (plat === "linux") {
    if (existsSync("/proc/sys/fs/binfmt_misc/WSLInterop") || process.env.WSL_DISTRO_NAME) {
      spawnDetachedWithFallback("wslview", [absPath], () => {
        const child = spawn("wslpath", ["-w", absPath], {
          stdio: ["ignore", "pipe", "ignore"],
        }) as unknown as EventedChild
        let out = ""
        child.stdout?.on("data", (b: Buffer) => {
          out += b.toString()
        })
        child.on("close", (code: number | null) => {
          if (code === 0) spawnDetachedWithFallback("explorer.exe", [out.trim()])
        })
      })
      return
    }
    spawnDetachedWithFallback("xdg-open", [absPath])
    return
  }
  if (plat === "darwin") {
    spawnDetachedWithFallback("open", [absPath])
    return
  }
  if (plat === "win32") {
    spawnDetachedWithFallback("cmd.exe", ["/c", "start", "", absPath])
    return
  }
}

export function revealInFileManager(absPath: string): void {
  if (!absPath) return
  if (platform() === "darwin") spawnDetachedWithFallback("open", ["-R", absPath])
  else openExternally(dirname(absPath))
}

function spawnDetachedWithFallback(cmd: string, args: readonly string[], onError?: () => void): void {
  spawnDetached(cmd, args, { onError: onError ? () => onError() : undefined })
}
