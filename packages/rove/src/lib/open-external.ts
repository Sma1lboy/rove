import { spawnDetached } from "@sma1lboy/rove-core/lib/node/process/spawn-detached.ts"

export function systemOpenArgv(absPath: string, platform: NodeJS.Platform = process.platform): readonly string[] {
  if (platform === "darwin") return ["open", absPath]
  if (platform === "win32") return ["cmd", "/c", "start", "", absPath]
  return ["xdg-open", absPath]
}

export function openWithSystemViewer(absPath: string): boolean {
  const [cmd, ...args] = systemOpenArgv(absPath)
  return spawnDetached(cmd ?? "", args)
}
