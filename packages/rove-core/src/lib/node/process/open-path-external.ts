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

export function openExternally(absPath: string, onFail?: () => void): void {
  if (!absPath) return
  const plat = platform()
  if (plat === "darwin") {
    spawnDetached("open", [absPath], { onError: onFail })
    return
  }
  if (plat === "win32") {
    spawnDetached("cmd.exe", ["/c", "start", "", absPath], { onError: onFail })
    return
  }
  if (existsSync("/proc/sys/fs/binfmt_misc/WSLInterop") || process.env.WSL_DISTRO_NAME) {
    spawnDetached("wslview", [absPath], { onError: () => openViaExplorer(absPath, onFail) })
    return
  }
  spawnDetached("xdg-open", [absPath], { onError: onFail })
}

function openViaExplorer(absPath: string, onFail?: () => void): void {
  let child: EventedChild
  try {
    child = spawn("wslpath", ["-w", absPath], { stdio: ["ignore", "pipe", "ignore"] }) as unknown as EventedChild
  } catch {
    onFail?.()
    return
  }
  let out = ""
  let failed = false
  child.stdout?.on("data", (b: Buffer) => {
    out += b.toString()
  })
  child.on("error", () => {
    failed = true
    onFail?.()
  })
  child.on("close", (code: number | null) => {
    if (failed) return
    if (code === 0 && out.trim()) spawnDetached("explorer.exe", [out.trim()], { onError: onFail })
    else onFail?.()
  })
}

export function revealInFileManager(absPath: string): void {
  if (!absPath) return
  if (platform() === "darwin") spawnDetached("open", ["-R", absPath])
  else openExternally(dirname(absPath))
}
