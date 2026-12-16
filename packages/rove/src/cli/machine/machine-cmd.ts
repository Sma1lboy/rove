import { SUBCOMMAND_VERBS } from "@sma1lboy/rove-api/cli/subcommands.ts"
import { argvHasFlag, hasHelpFlag, parseStrictInt } from "@sma1lboy/rove-core/lib/argv.ts"
import { type DiscoverResult, learnedFrom, sshServerIsWindows } from "@sma1lboy/rove-core/machines/discover.ts"
import {
  type MachineConfig,
  addMachine,
  dedupeMachines,
  defaultMachineAlias,
  duplicateAliasOf,
  getMachine,
  isValidMachineAlias,
  listMachines,
  parseSshTarget,
  removeMachine,
  sanitizeAlias,
  setMachineIdentity,
  sshTargetOf,
  updateMachine,
} from "@sma1lboy/rove-core/machines/registry.ts"
import { readMachines } from "@sma1lboy/rove-core/machines/registry.ts"
import { machineSocketDir } from "@sma1lboy/rove-core/machines/ssh-args.ts"
import { isWindowsMachine } from "@sma1lboy/rove-core/machines/windows-remote.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import { checkHostKey } from "../../machines/host-key.ts"
import {
  installReverseTunnel,
  reverseTunnelArgv,
  tunnelServicePath,
  uninstallReverseTunnel,
} from "../../machines/reverse-tunnel.ts"
import { type SetupRuntime, establishMachine } from "../../machines/setup.ts"
import { INBOUND_CLASSES, deniedClasses, setInbound } from "../api/inbound.ts"
import { defaultFixRuntime } from "../doctor/doctor-fix.ts"
import { machineMcp } from "./machine-mcp.ts"
import { machinePrimary } from "./machine-primary.ts"
import { SANDBOX_USAGE, machineSandbox } from "./machine-sandbox.ts"

const CLI_NAME = ROVE_PRODUCT_NAME

const MACHINE_USAGE = [
  `Usage: ${CLI_NAME} machine <${SUBCOMMAND_VERBS.machine.join("|")}> [options]`,
  "",
  "Manage the other computers running Rove. Each one is reached over SSH;",
  "its tasks appear in the sidebar under a row of its own.",
  "",
  "Commands:",
  "  add <ssh-target>        Register a machine (verifies it, offering fixes, before saving)",
  "  doctor [alias]          Re-check registered machines and offer the same fixes",
  "  update [alias]          Update Rove on a machine (all of them without an alias) and restart its daemon",
  "  remove <alias>          Forget a machine (nothing on it is touched; a sandbox is closed)",
  "  list                    Show registered machines",
  "  tunnel <alias>          Keep a reverse tunnel to <alias> so it can reach THIS machine",
  "  inbound [allow|deny <class>]  What other machines' hubs may run here (default: everything)",
  "  primary [<path>] [--clear]    The checkout a repo id resolves to here when there are several",
  "  mcp <alias> [<name> <url>|<name> --clear]  MCP servers on <alias> to forward into sessions whose workspace is there",
  ...SANDBOX_USAGE,
  "  sandbox-exec [-t] <id> <command>  Run a command in an E2B sandbox (a sandbox machine's `ssh`)",
  "",
  "Add options:",
  "  --alias <name>          Local name for the machine (default: the target you typed)",
  "  --port <n>              SSH port (default: whatever ssh_config says)",
  "  --identity <file>       SSH private key (default: ssh-agent / ssh_config)",
  "  --yes                   Run every offered fix without asking (add, doctor)",
  "",
  "Tunnel options (when <alias> cannot reach this machine, e.g. WSL behind Windows NAT):",
  "  --install               Run it as a login service (systemd user unit / launchd agent)",
  "  --uninstall             Stop and remove that service",
  "  --print                 Print the ssh command and service file; change nothing (default)",
  "  --remote-port <n>       Port on <alias>'s loopback that leads back here (default 2222)",
  "  --local-port <n>        This machine's sshd port (default 22)",
  "  Then on <alias>: machine add <you>@127.0.0.1:<remote-port>",
  "",
  "  <ssh-target> is [user@]host[:port] — usually just an ssh_config Host alias.",
  "  In a terminal, a key the machine rejects or a missing Rove is offered as",
  "  a fix (a dedicated hub key, the install script) instead of an error.",
  "",
].join("\n")

function usageError(message: string): never {
  process.stderr.write(`${CLI_NAME} machine: ${message}\n\n${MACHINE_USAGE}\n`)
  process.exit(2)
}

function fail(message: string): never {
  process.stderr.write(`${CLI_NAME} machine: ${message}\n`)
  process.exit(1)
}

function flagValue(argv: readonly string[], name: string): string | undefined {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === undefined) continue
    if (arg.startsWith(`--${name}=`)) return arg.slice(name.length + 3)
    if (arg !== `--${name}`) continue
    const value = argv[i + 1]
    if (value === undefined || value.startsWith("--")) usageError(`--${name} needs a value`)
    return value
  }
  return undefined
}

function rejectUnknownFlags(
  argv: readonly string[],
  valueFlags: ReadonlySet<string>,
  boolFlags: ReadonlySet<string>,
): void {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === undefined || !arg.startsWith("-")) continue
    if (boolFlags.has(arg)) continue
    const eq = arg.indexOf("=")
    const name = eq === -1 ? arg : arg.slice(0, eq)
    if (valueFlags.has(name)) {
      if (eq === -1) i++
      continue
    }
    usageError(`unknown flag "${arg}"`)
  }
}

export async function runMachineSubcommand(argv: readonly string[]): Promise<void> {
  const [verb, ...rest] = argv
  if (!verb || verb === "--help" || verb === "-h" || verb === "help") {
    process.stdout.write(`${MACHINE_USAGE}\n`)
    return
  }
  if (!SUBCOMMAND_VERBS.machine.includes(verb)) usageError(`unknown verb "${verb}"`)
  if (verb === "sandbox-exec") {
    const { sandboxExec } = await import("@sma1lboy/rove-core/machines/sandbox.ts")
    process.exitCode = await sandboxExec(rest)
    return
  }
  if (hasHelpFlag(rest)) {
    process.stdout.write(`${MACHINE_USAGE}\n`)
    return
  }
  if (verb === "list") {
    if (rest.length > 0) usageError(`list takes no arguments (got "${rest[0]}")`)
    return list()
  }
  if (verb === "add") return await add(rest)
  if (verb === "doctor") return await doctor(rest)
  if (verb === "update") return await update(rest)
  if (verb === "remove") return await remove(rest)
  if (verb === "tunnel") return tunnel(rest)
  if (verb === "inbound") return inbound(rest)
  if (verb === "primary") return machinePrimary(rest, usageError, fail)
  if (verb === "mcp") return machineMcp(rest, usageError, fail)
  if (verb === "sandbox") return machineSandbox(rest, usageError, fail)
  usageError(`unknown verb "${verb}"`)
}

async function add(argv: readonly string[]): Promise<void> {
  rejectUnknownFlags(argv, new Set(["--alias", "--port", "--identity"]), new Set(["--yes", "-y"]))
  const target = positionalOf(argv)
  if (!target) usageError("add needs an ssh target, e.g. `machine add narwhal`")
  const parsed = parseSshTarget(target)
  if (!parsed) usageError(`"${target}" is not a valid ssh target ([user@]host[:port])`)
  const portFlag = flagValue(argv, "port")
  const port = portFlag !== undefined ? parseStrictInt(portFlag, { min: 1, max: 65535 }) : parsed.port
  if (portFlag !== undefined && port === undefined) usageError("--port must be 1-65535")
  if (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) usageError("--port must be 1-65535")
  const identity = flagValue(argv, "identity")

  const requested = flagValue(argv, "alias")
  if (requested && !isValidMachineAlias(requested)) {
    usageError(`--alias must be letters/digits/._- and cannot be "local" (got "${requested}")`)
  }
  const probeAlias = requested ?? sanitizeAlias(parsed.host)
  const config: MachineConfig = {
    host: parsed.host,
    ...(parsed.user ? { user: parsed.user } : {}),
    ...(port ? { port } : {}),
    auth: identity ? { kind: "key", keyPath: identity } : { kind: "key" },
  }

  await confirmHostKey(config)
  process.stderr.write(`${CLI_NAME} machine: contacting ${sshTargetOf(config)}…\n`)
  const established = await establishMachine(probeAlias, config, setupRuntime(argv))
  if (!established.ok) fail("nothing was saved")
  const found = established.found
  const settled = established.config

  const alias =
    requested ??
    defaultMachineAlias({
      typedHost: parsed.host,
      typedUser: parsed.user,
      port,
      remoteHostname: found.status.hostname,
    })
  if (!isValidMachineAlias(alias))
    fail(`could not derive a usable alias from "${found.status.hostname}" — pass --alias`)

  const identityTriple = {
    hostname: found.status.hostname,
    homeDir: found.status.homeDir,
    daemonPid: found.status.daemonPid,
  }
  const duplicate = duplicateAliasOf(readMachines(loadStateFile()), alias, identityTriple)

  const learned = learnedFrom(found)
  const sockets = learned.sockets
  if (found.roveBin) {
    process.stderr.write(
      `${CLI_NAME} machine: rove is not on ${alias}'s non-interactive PATH; using ${found.roveBin}\n`,
    )
  }
  addMachine(alias, { ...settled, ...learned, identity: identityTriple })
  setMachineIdentity(alias, identityTriple)
  const { ensureForwards } = await import("@sma1lboy/rove-core/machines/tunnel.ts")
  const up = await ensureForwards({
    alias,
    config: { ...settled, ...learned },
    remoteDaemonSocket: sockets.daemon,
    remotePtySocket: sockets.pty,
  })

  process.stdout.write(
    `${CLI_NAME} machine: ${alias} → ${sshTargetOf(settled)} (rove ${found.status.roveVersion || "?"} on ${found.status.hostname || "?"})\n`,
  )
  if (!up) {
    process.stderr.write(
      `${CLI_NAME} machine: registered, but could not forward ${alias}'s socket yet — it will show as offline until the connection comes up\n`,
    )
  }
  if (duplicate) {
    process.stdout.write(
      `${CLI_NAME} machine: ${alias} is the same machine as ${duplicate} (hostname/homeDir/pid match) — the sidebar shows one row\n`,
    )
  }
}

function setupRuntime(argv: readonly string[]): SetupRuntime {
  const yes = argv.includes("--yes") || argv.includes("-y")
  const fixRuntime = defaultFixRuntime()
  return {
    confirm: fixRuntime.confirm,
    exec: fixRuntime.exec,
    out: (line) => process.stderr.write(`${line}\n`),
    ask: !yes,
    planOnly: !yes && process.stdin.isTTY !== true,
  }
}

async function doctor(argv: readonly string[]): Promise<void> {
  rejectUnknownFlags(argv, new Set(), new Set(["--yes", "-y"]))
  const alias = positionalOf(argv)
  const entries = listMachines().filter((m) => !alias || m.alias === alias)
  if (alias && entries.length === 0) fail(`no machine named "${alias}" (see \`${CLI_NAME} machine list\`)`)
  if (entries.length === 0) {
    process.stdout.write(`No machines registered. Add one with \`${CLI_NAME} machine add <ssh-target>\`.\n`)
    return
  }
  const rt = setupRuntime(argv)
  const { ensureForwards } = await import("@sma1lboy/rove-core/machines/tunnel.ts")
  let failed = 0
  for (const { alias: name, loginPath: _relearned, ...config } of entries) {
    process.stderr.write(`${CLI_NAME} machine: checking ${name} (${sshTargetOf(config)})…\n`)
    const established = await establishMachine(name, config, rt)
    if (!established.ok) {
      failed++
      process.stdout.write(`${name}  ✗  ${established.failure.code}\n`)
      continue
    }
    const { found } = established
    const learned = learnedFrom(found)
    const sockets = learned.sockets
    const settled = { ...established.config, ...learned }
    updateMachine(name, settled)
    const up = await ensureForwards({
      alias: name,
      config: settled,
      remoteDaemonSocket: sockets.daemon,
      remotePtySocket: sockets.pty,
    })
    const version = found.status.roveVersion || "?"
    const skew = version !== CURRENT_VERSION ? ` (this machine runs ${CURRENT_VERSION})` : ""
    process.stdout.write(
      `${name}  ${up ? "✓" : "✗ socket not forwarded"}  rove ${version}${skew} on ${found.status.hostname || "?"}\n`,
    )
    for (const note of await doctorNotes(name, settled, found)) process.stdout.write(`  ${note}\n`)
    if (!up) failed++
  }
  if (failed > 0) process.exitCode = 1
}

async function update(argv: readonly string[]): Promise<void> {
  rejectUnknownFlags(argv, new Set(), new Set())
  const alias = positionalOf(argv)
  const entries = dedupeMachines(listMachines()).filter((m) => !alias || m.alias === alias)
  if (alias && entries.length === 0) fail(`no machine named "${alias}" (see \`${CLI_NAME} machine list\`)`)
  if (entries.length === 0) {
    process.stdout.write(`No machines registered. Add one with \`${CLI_NAME} machine add <ssh-target>\`.\n`)
    return
  }
  const { upgradeMachine } = await import("@sma1lboy/rove-core/machines/upgrade.ts")
  let failed = 0
  for (const entry of entries) {
    process.stderr.write(`${CLI_NAME} machine: updating ${entry.alias} (${sshTargetOf(entry)})…\n`)
    try {
      const done = await upgradeMachine(entry)
      const now = done.to ?? "?"
      const skew = now !== CURRENT_VERSION ? ` (this machine runs ${CURRENT_VERSION})` : ""
      process.stdout.write(
        done.changed
          ? `${entry.alias}  ✓  rove ${done.from ?? "?"} → ${now}${skew}\n`
          : `${entry.alias}  ✓  already on rove ${now}${skew}\n`,
      )
    } catch (err) {
      failed++
      process.stdout.write(`${entry.alias}  ✗  ${err instanceof Error ? err.message : String(err)}\n`)
    }
  }
  if (failed > 0) process.exitCode = 1
}

async function doctorNotes(name: string, config: MachineConfig, found: DiscoverResult): Promise<string[]> {
  const notes: string[] = []
  const windows = isWindowsMachine(config)
  if (found.status.roveVersion && found.status.roveVersion !== CURRENT_VERSION) {
    notes.push(
      `versions differ: \`${CLI_NAME} machine update ${name}\` updates that machine from here; if this one is the older, \`${CLI_NAME} update\`.`,
    )
  }
  if (windows && found.shellNoise) {
    notes.push(
      `${name}'s shell prints ${found.shellNoise} bytes before every command (a PowerShell profile?). Rove skips them, but each connection waits for that profile. Keep it to your own logins: wrap it in \`if (-not [Console]::IsOutputRedirected) { … }\`.`,
    )
  }
  if (!windows && (await sshServerIsWindows(name, config))) {
    notes.push(
      `${name}'s sshd is OpenSSH for Windows, but its commands run in a Unix shell (DefaultShell is bash or WSL), so this is the Rove in that shell, not native Windows Rove. For native Rove, set DefaultShell back (elevated): Remove-ItemProperty -Path HKLM:\\SOFTWARE\\OpenSSH -Name DefaultShell`,
    )
  }
  return notes
}

async function confirmHostKey(config: MachineConfig): Promise<void> {
  const check = await checkHostKey(config)
  if (check.state !== "unknown") return
  const write = (line: string): void => {
    process.stderr.write(`${line}\n`)
  }
  write(
    `${CLI_NAME} machine: first connection to ${sshTargetOf(config)} (${check.destination.knownHostsName}). Its host key:`,
  )
  for (const line of check.fingerprints) write(`  ${line}`)
  if (process.stdin.isTTY !== true) {
    write(`${CLI_NAME} machine: not a terminal; trusting it on first use, as ssh would`)
    return
  }
  write("Compare it with the machine's own `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` if you can.")
  if (!(await defaultFixRuntime().confirm("Trust this host key? [y/N] "))) {
    fail("host key not trusted; nothing was saved")
  }
  check.trust()
}

async function remove(argv: readonly string[]): Promise<void> {
  rejectUnknownFlags(argv, new Set(), new Set())
  const alias = argv[0]
  if (!alias) usageError("remove needs an alias, e.g. `machine remove narwhal`")
  if (argv.length > 1) usageError(`unexpected argument "${argv[1]}"`)
  const config = getMachine(alias)
  if (!config) fail(`no machine named "${alias}" (see \`${CLI_NAME} machine list\`)`)
  if (config.sandbox) {
    const { disposeSandboxMachine } = await import("@sma1lboy/rove-core/machines/sandbox.ts")
    await disposeSandboxMachine(alias).catch((err: unknown) => fail(err instanceof Error ? err.message : String(err)))
    process.stdout.write(`${CLI_NAME} machine: ${alias} was a sandbox; it is closed and forgotten.\n`)
    return
  }
  removeMachine(alias)
  process.stdout.write(
    `${CLI_NAME} machine: removed ${alias}. Nothing on that machine was changed — its daemon, tasks and worktrees are untouched.\n`,
  )
  process.stdout.write(`${CLI_NAME} machine: leftover sockets live in ${machineSocketDir(alias)}\n`)
}

function tunnel(argv: readonly string[]): void {
  rejectUnknownFlags(argv, new Set(["--remote-port", "--local-port"]), new Set(["--install", "--uninstall", "--print"]))
  const alias = positionalOf(argv)
  if (!alias) usageError("tunnel needs the alias of the machine to tunnel to, e.g. `machine tunnel mac --install`")
  const entry = getMachine(alias)
  if (!entry) fail(`no machine named "${alias}" (see \`${CLI_NAME} machine list\`)`)
  const port = (name: string, fallback: number) => {
    const raw = flagValue(argv, name)
    if (raw === undefined) return fallback
    const n = parseStrictInt(raw, { min: 1, max: 65535 })
    if (n === undefined) usageError(`--${name} must be a port number`)
    return n
  }
  const ports = { remotePort: port("remote-port", 2222), localPort: port("local-port", 22) }
  if (argvHasFlag(argv, "--uninstall")) {
    const removed = uninstallReverseTunnel(alias)
    process.stdout.write(
      removed
        ? `${CLI_NAME} machine: removed the tunnel service ${removed}
`
        : `${CLI_NAME} machine: no tunnel service for ${alias}
`,
    )
    return
  }
  if (!argvHasFlag(argv, "--install")) {
    process.stdout.write(`${reverseTunnelArgv(entry, ports).join(" ")}
`)
    const path = tunnelServicePath(alias)
    process.stdout.write(
      path
        ? `
--install writes ${path} and starts it.
`
        : `
No service manager Rove supports here; keep the command above running yourself.
`,
    )
    return
  }
  try {
    const result = installReverseTunnel(alias, entry, ports)
    process.stdout.write(`${CLI_NAME} machine: wrote ${result.path}
`)
    if (!result.started) fail(`the service did not start: ${result.detail}`)
    process.stdout.write(
      `${CLI_NAME} machine: tunnel to ${alias} is up and restarts on its own. On ${alias}, register this machine with \`${CLI_NAME} machine add <you>@127.0.0.1:${ports.remotePort}\`.
`,
    )
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err))
  }
}

function inbound(argv: readonly string[]): void {
  const [action, cls] = argv
  if (action === "allow" || action === "deny") {
    if (!cls || !INBOUND_CLASSES.includes(cls))
      usageError(`inbound ${action} needs one of: ${INBOUND_CLASSES.join(", ")}`)
    const denied = setInbound(cls, action === "allow")
    process.stdout.write(
      `${CLI_NAME} machine: other machines ${action === "allow" ? "may now" : "may no longer"} run "${cls}" verbs here. Denied: ${denied.length ? denied.join(", ") : "nothing"}\n`,
    )
    return
  }
  if (action !== undefined) usageError("inbound takes allow|deny <class>, or nothing to show the policy")
  const denied = new Set(deniedClasses())
  for (const c of INBOUND_CLASSES) process.stdout.write(`${c.padEnd(11)} ${denied.has(c) ? "deny" : "allow"}\n`)
}

function list(): void {
  const machines = listMachines()
  if (machines.length === 0) {
    process.stdout.write(`No machines registered. Add one with \`${CLI_NAME} machine add <ssh-target>\`.\n`)
    return
  }
  const all = readMachines(loadStateFile())
  const rows = machines.map((entry) => {
    const duplicate = entry.identity ? duplicateAliasOf(all, entry.alias, entry.identity) : null
    return [
      entry.alias,
      sshTargetOf(entry),
      entry.identity?.hostname ?? "—",
      duplicate ? `same machine as ${duplicate}` : "",
    ]
  })
  const widths = [0, 1, 2].map((i) => Math.max(...rows.map((row) => (row[i] ?? "").length), 0))
  for (const row of rows) {
    const line = [0, 1, 2].map((i) => (row[i] ?? "").padEnd(widths[i] ?? 0)).join("  ")
    process.stdout.write(`${line}${row[3] ? `  ${row[3]}` : ""}\n`.replace(/\s+$/, "\n"))
  }
}

const SWITCHES = new Set(["--yes", "-y", "--install", "--uninstall", "--print"])

function positionalOf(argv: readonly string[]): string | undefined {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === undefined) continue
    if (arg.startsWith("-")) {
      if (!arg.includes("=") && !SWITCHES.has(arg)) i++
      continue
    }
    return arg
  }
  return undefined
}
