import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { hostname } from "node:os"
import { join } from "node:path"
import { shQuote } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { downloadThenRun } from "@sma1lboy/rove-core/lib/pure/shell-command.ts"
import {
  type DiscoverFailure,
  type DiscoverResult,
  discoverMachine,
  isTooOld,
  remoteRove,
} from "@sma1lboy/rove-core/machines/discover.ts"
import { type MachineConfig, sshTargetOf } from "@sma1lboy/rove-core/machines/registry.ts"
import { hubKeyPath, machineSshArgs } from "@sma1lboy/rove-core/machines/ssh-args.ts"
import { isWindowsMachine, windowsAuthorizeKeySteps } from "@sma1lboy/rove-core/machines/windows-remote.ts"

export type SetupFix =
  | {
      readonly kind: "run" | "install"
      readonly id: string
      readonly label: string
      readonly shown: string
      readonly why: string
      readonly command?: string
      readonly display?: string
      argv(): readonly string[]
      readonly apply?: (config: MachineConfig) => MachineConfig
    }
  | { readonly kind: "manual"; readonly id: string; readonly label: string; readonly action: string }

const INSTALL_URL = "https://rove.run/install.sh"
const INSTALL_SCRIPT = `curl -fsSL ${INSTALL_URL} | sh`

export function installRoveCommand(args: readonly string[] = []): string {
  const failed = "Could not download the Rove installer, so nothing was installed. Check this machine's connection."
  return `sh -c ${shQuote(downloadThenRun(INSTALL_URL, args, failed))}`
}

export function fixesFor(
  failure: DiscoverFailure,
  alias: string,
  config: MachineConfig,
  keyPath = hubKeyPath(),
): SetupFix[] {
  const target = sshTargetOf(config)
  const ssh = (cmd: string, batch = true): string[] => [...machineSshArgs(alias, config, { batch }), cmd]
  if (failure.code === "SSH_FAILED" && failure.ssh === "auth-denied" && config.auth.kind === "key" && failure.windows) {
    if (!existsSync(`${keyPath}.pub`)) return [hubKeyFix(keyPath)]
    const steps = windowsAuthorizeKeySteps(readFileSync(`${keyPath}.pub`, "utf8"))
    return [
      {
        kind: "manual",
        id: "windows-authorize-hub-key",
        label: `Authorize this hub's key on ${target}`,
        action: [
          `on ${target}, in PowerShell:`,
          ...steps.map((step) => `      ${step}`),
          `    then: rove machine add ${target}${config.port ? ` --port ${config.port}` : ""} --alias ${alias} --identity ${keyPath}`,
        ].join("\n"),
      },
    ]
  }
  if (failure.code === "SSH_FAILED" && failure.ssh === "auth-denied" && config.auth.kind === "key") {
    const fixes: SetupFix[] = existsSync(keyPath) ? [] : [hubKeyFix(keyPath)]
    fixes.push({
      kind: "run",
      id: "install-hub-key",
      label: `Authorize that key on ${target}`,
      shown: `ssh ${target} 'append ${keyPath}.pub to ~/.ssh/authorized_keys'`,
      why: "The one interactive step: ssh asks for your password on that machine once. Rove never sees it.",
      argv: () => ssh(authorizeKeyScript(readFileSync(`${keyPath}.pub`, "utf8").trim()), false),
      apply: (c) => ({ ...c, auth: { kind: "key", keyPath } }),
    })
    return fixes
  }
  if (failure.code === "SSH_FAILED") return []
  if (failure.code === "NO_ROVE" && failure.windows) {
    return [
      {
        kind: "install",
        id: "install-rove",
        label: `Install Rove on ${target}`,
        shown: `ssh ${target} '${WINDOWS_INSTALL}'`,
        why: "The Windows install: npm puts rove on that user's PATH (it needs Node.js and Git for Windows there).",
        command: WINDOWS_INSTALL,
        argv: () => ssh(WINDOWS_INSTALL),
      },
    ]
  }
  if (failure.code === "NO_ROVE") {
    return [
      {
        kind: "install",
        id: "install-rove",
        label: `Install Rove on ${target}`,
        shown: `ssh ${target} '${INSTALL_SCRIPT}'`,
        why: "The official install script: sets up Bun if needed, then Rove, for that user only.",
        command: installRoveCommand(),
        display: INSTALL_SCRIPT,
        argv: () => ssh(installRoveCommand()),
      },
    ]
  }
  if (isTooOld(failure)) {
    return [
      {
        kind: "install",
        id: "update-rove",
        label: `Update Rove on ${target}`,
        shown: `ssh ${target} 'rove update'`,
        why: "Its Rove is too old for this hub; `rove update` moves it to the current release.",
        command: remoteRove(config, ["update"]),
        argv: () => ssh(remoteRove(config, ["update"])),
      },
    ]
  }
  const log = isWindowsMachine(config)
    ? `ssh ${target} 'powershell -NoProfile -Command "Get-Content -Tail 40 $env:USERPROFILE\\.rove\\daemon.log"'`
    : `ssh ${target} 'tail -n 40 ~/.rove/daemon.log'`
  return [{ kind: "manual", id: "daemon-log", label: `Rove on ${target} would not start its daemon`, action: log }]
}

const WINDOWS_INSTALL = "npm install -g @sma1lboy/rove"

export function hubKeyFix(keyPath: string): SetupFix {
  return {
    kind: "run",
    id: "hub-key",
    label: "Create a key this hub logs in with",
    shown: `ssh-keygen -t ed25519 -N "" -C ${hubKeyComment()} -f ${keyPath}`,
    why: "A dedicated key revokes this hub alone: delete its one line on the machine. No passphrase, so the hub can reconnect unattended; the file is owner-only.",
    argv: () => {
      mkdirSync(join(keyPath, ".."), { recursive: true, mode: 0o700 })
      return ["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", hubKeyComment(), "-f", keyPath]
    },
  }
}

function hubKeyComment(): string {
  return `rove-hub@${hostname()}`
}

export function authorizeKeyScript(publicKey: string): string {
  const line = shQuote(publicKey)
  return [
    "umask 077",
    "mkdir -p ~/.ssh",
    "touch ~/.ssh/authorized_keys",
    `grep -qxF ${line} ~/.ssh/authorized_keys || printf '%s\\n' ${line} >> ~/.ssh/authorized_keys`,
  ].join(" && ")
}

export interface SetupRuntime {
  readonly confirm: (question: string) => Promise<boolean>
  readonly exec: (argv: readonly string[]) => Promise<number>
  readonly out: (line: string) => void
  readonly ask: boolean
  readonly planOnly: boolean
  readonly discover?: typeof discoverMachine
}

export type SetupOutcome =
  | { readonly ok: true; readonly found: DiscoverResult; readonly config: MachineConfig }
  | { readonly ok: false; readonly failure: DiscoverFailure }

export async function establishMachine(alias: string, initial: MachineConfig, rt: SetupRuntime): Promise<SetupOutcome> {
  const discover = rt.discover ?? discoverMachine
  let config = initial
  const tried = new Set<string>()
  for (;;) {
    const found = await discover(alias, config)
    if (found.ok) return { ok: true, found, config: found.roveBin ? { ...config, roveBin: found.roveBin } : config }
    rt.out(found.message)
    const fixes = fixesFor(found, alias, config)
    const runnable = fixes.filter((f) => f.kind !== "manual" && !tried.has(f.id))
    for (const fix of fixes) {
      if (fix.kind === "manual") rt.out(`  → ${fix.action}`)
    }
    if (runnable.length === 0) return { ok: false, failure: found }
    for (const fix of runnable) {
      if (fix.kind === "manual") continue
      tried.add(fix.id)
      rt.out(`  ${fix.label}`)
      rt.out(`    will run: ${fix.shown}`)
      rt.out(`    ${fix.why}`)
      if (rt.planOnly) continue
      if (rt.ask && !(await rt.confirm("    Run it? [y/N] "))) return { ok: false, failure: found }
      const code = await rt.exec(fix.argv())
      if (code !== 0) {
        rt.out(`    failed (exit ${code})`)
        return { ok: false, failure: found }
      }
      if (fix.apply) config = fix.apply(config)
    }
    if (rt.planOnly) {
      rt.out("  Not a terminal: nothing was run. Re-run in a terminal, or pass --yes.")
      return { ok: false, failure: found }
    }
  }
}
