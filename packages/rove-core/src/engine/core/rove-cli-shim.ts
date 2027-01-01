import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { ENGINE_ACTIVITY_KINDS } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import { HOOK_ENV_NAMES } from "@sma1lboy/rove-core/engine/hooks/hook-report.ts"
import { roveStateDir } from "@sma1lboy/rove-core/env.ts"
import { roveCliInvocation } from "@sma1lboy/rove-core/lib/node/process/invocation.ts"
import { quoteShellArg } from "@sma1lboy/rove-core/lib/pure/shell-command.ts"
import { HOOK_SPOOL_DIR, HOOK_SPOOL_MARKER } from "@sma1lboy/rove-daemon/daemon/activity/hook-spool.ts"
import { startFileWatchTrigger } from "@sma1lboy/rove-daemon/daemon/automations/file-watch-trigger.ts"

export function roveCliShimDir(invocation: readonly string[]): string {
  const install = createHash("sha1").update(invocation.join("\0")).digest("hex").slice(0, 8)
  return join(roveStateDir(), "bin", install)
}

const ZSH = ["/bin/zsh", "/usr/bin/zsh"]

function hookSpoolScript(): string[] {
  const env = HOOK_ENV_NAMES.map((name) => `"${name}=$${name}"`).join(" ")
  return [
    'if [ "$1" = hook ] && [ -z "$ROVE_HOOK_DEBUG" ]; then case "$2" in',
    `${ENGINE_ACTIVITY_KINDS.join("|")})`,
    '  d="${ROVE_HOME_DIR:-$HOME}/.rove"',
    `  s="$d/${HOOK_SPOOL_DIR}"`,
    `  if { IFS= read -r p && IFS= read -r k; } <"$s/${HOOK_SPOOL_MARKER}" &&`,
    '    { IFS= read -r q; } <"$d/daemon.pid" && [ "$p" = "$q" ] &&',
    '    [ "${ROVE_DAEMON_SOCKET_PATH:-$k}" = "$k" ] && kill -0 "$p" &&',
    "    zmodload zsh/system zsh/datetime && zmodload -F zsh/files b:zf_mv b:zf_rm; then",
    "    umask 077",
    '    f="$s/$EPOCHREALTIME-$$"',
    "    if {",
    `      printf '%s\\0' "$PWD" "$((ARGC-1))" "\${@:2}" ${env} '' && e=0 || e=1`,
    "      w=0.5",
    '      while [ ! -t 0 ] && sysread -s 65536 -t "$w" b; do',
    '        syswrite -- "$b" || { e=1; break; }',
    "        case \"$b\" in *'}'|*'}'$'\\n') w=0.05;; *) w=0.5;; esac",
    "      done",
    "      [ $e = 0 ]",
    '    } >"$f.tmp" && zf_mv "$f.tmp" "$f"; then exit 0; fi',
    '    zf_rm -f "$f.tmp"',
    "    exec </dev/null",
    "  fi 2>/dev/null;;",
    "esac; fi",
  ]
}

export function roveCliShimScript(
  dir: string,
  argv: readonly string[],
  zsh: string | null = ZSH.find((path) => existsSync(path)) ?? null,
): string {
  const [b, e, d] = [argv[0] ?? "", argv.at(-1) ?? "", dir].map((v) => quoteShellArg(v))
  return [
    ...(zsh ? [`#!${zsh} -f`, ...hookSpoolScript()] : ["#!/bin/sh"]),
    `if [ -x ${b} ] && [ -f ${e} ]; then exec ${argv.map((v) => quoteShellArg(v)).join(" ")} "$@"; fi`,
    'if [ -x "$HOME/.rove/core/rove" ]; then exec "$HOME/.rove/core/rove" "$@"; fi',
    `PATH=$(printf '%s' ":$PATH:" | awk -v d=${d} 'BEGIN{RS=":";ORS=":"} $0!="" && $0!=d')`,
    'PATH="${PATH%:}"',
    "export PATH",
    '[ "$1" != hook ] || command -v rove >/dev/null 2>&1 || exit 0',
    'exec rove "$@"',
    "",
  ].join("\n")
}

export function installShim(path: string, script: string): void {
  try {
    if (readFileSync(path, "utf8") === script) return
  } catch {}
  mkdirSync(dirname(path), { recursive: true })
  const staging = `${path}.${process.pid}`
  writeFileSync(staging, script, { mode: 0o755 })
  renameSync(staging, path)
}

export function ensureRoveCliShim(dir: string, argv: readonly string[]): string {
  installShim(join(dir, "rove"), roveCliShimScript(dir, argv))
  return dir
}

function shimmable(invocation: readonly string[]): boolean {
  return process.platform !== "win32" && invocation.length >= 2 && /\.[jt]s$/.test(invocation.at(-1) ?? "")
}

function adoptOlderShims(bin: string, invocation: readonly string[]): void {
  try {
    for (const name of readdirSync(bin))
      if (/^[0-9a-f]{8}$/.test(name) && existsSync(join(bin, name, "rove")))
        ensureRoveCliShim(join(bin, name), invocation)
  } catch {}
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
    adoptOlderShims(dir, invocation)
  }
  roveCliShimExport(invocation)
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
