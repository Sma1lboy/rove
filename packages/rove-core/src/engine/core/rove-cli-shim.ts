import { createHash } from "node:crypto"
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { roveStateDir } from "@sma1lboy/rove-core/env.ts"
import { roveCliInvocation } from "@sma1lboy/rove-core/lib/node/process/invocation.ts"
import { quoteShellArg } from "@sma1lboy/rove-core/lib/pure/shell-command.ts"
import { startFileWatchTrigger } from "@sma1lboy/rove-daemon/daemon/automations/file-watch-trigger.ts"

export function roveCliShimDir(invocation: readonly string[]): string {
  const install = createHash("sha1").update(invocation.join("\0")).digest("hex").slice(0, 8)
  return join(roveStateDir(), "bin", install)
}

export function roveCliShimScript(dir: string, argv: readonly string[]): string {
  const [b, e, d] = [argv[0] ?? "", argv.at(-1) ?? "", dir].map((v) => quoteShellArg(v))
  return [
    "#!/bin/sh",
    `if [ -x ${b} ] && [ -f ${e} ]; then exec ${argv.map((v) => quoteShellArg(v)).join(" ")} "$@"; fi`,
    `PATH=$(printf '%s' ":$PATH:" | awk -v d=${d} 'BEGIN{RS=":";ORS=":"} $0!="" && $0!=d')`,
    'PATH="${PATH%:}"',
    "export PATH",
    'exec rove "$@"',
    "",
  ].join("\n")
}

export function ensureRoveCliShim(dir: string, argv: readonly string[]): string {
  const path = join(dir, "rove")
  const script = roveCliShimScript(dir, argv)
  try {
    if (readFileSync(path, "utf8") === script) return dir
  } catch {}
  mkdirSync(dir, { recursive: true })
  writeFileSync(path, script)
  chmodSync(path, 0o755)
  return dir
}

function shimmable(invocation: readonly string[]): boolean {
  return process.platform !== "win32" && invocation.length >= 2 && /\.[jt]s$/.test(invocation.at(-1) ?? "")
}

export function keepSharedRoveCliShim(
  invocation: readonly string[] = roveCliInvocation({ sameInstall: true }),
): () => void {
  if (!shimmable(invocation)) return () => {}
  const dir = join(roveStateDir(), "bin")
  const claim = (): void => {
    try {
      ensureRoveCliShim(dir, invocation)
    } catch {}
  }
  claim()
  return startFileWatchTrigger({ filePath: join(dir, "rove"), debounceMs: 50, onTrigger: claim, onError: () => {} })
}

export function roveCliShimExport(invocation: readonly string[] = roveCliInvocation({ sameInstall: true })): string {
  if (!shimmable(invocation)) return ""
  try {
    return ` PATH=${quoteShellArg(ensureRoveCliShim(roveCliShimDir(invocation), invocation))}:"$PATH"`
  } catch {
    return ""
  }
}
