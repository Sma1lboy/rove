import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join, sep } from "node:path"
import { ROVE_STATE_DIR_BASENAME, readRoveHomeDirEnv } from "../compat-env.ts"
import { writeTextAtomicSync } from "../daemon/infra/json-file.ts"
import { type DaemonCore, versionOnDisk } from "../daemon/runtime/daemon-core.ts"
import { isNewerSemver } from "../version.ts"

export const RUN_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run"

export const shellQuote = (arg: string) => (/^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", "'\\''")}'`)
export const xml = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
const unxml = (s: string) => s.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&")
export const winQuote = (arg: string) => (/[\s"]/.test(arg) ? `"${arg}"` : arg)

export interface ServiceNames {
  readonly label: string
  readonly unit: string
}

const tagOf = (roveHome: string) => createHash("sha256").update(roveHome).digest("hex").slice(0, 8)

export function daemonServiceNames(roveHome: string | undefined): ServiceNames & { readonly runValue: string } {
  if (!roveHome) return { label: "run.rove.daemon", unit: "rove.service", runValue: "Rove" }
  const tag = tagOf(roveHome)
  return { label: `run.rove.daemon.${tag}`, unit: `rove-${tag}.service`, runValue: `Rove-${tag}` }
}

export function webServiceNames(roveHome: string | undefined): ServiceNames {
  if (!roveHome) return { label: "run.rove.web", unit: "rove-web.service" }
  const tag = tagOf(roveHome)
  return { label: `run.rove.web.${tag}`, unit: `rove-web-${tag}.service` }
}

export function servicePath(names: ServiceNames, platform: NodeJS.Platform = process.platform): string | null {
  if (platform === "linux") return join(homedir(), ".config", "systemd", "user", names.unit)
  if (platform === "darwin") return join(homedir(), "Library", "LaunchAgents", `${names.label}.plist`)
  return null
}

export const KEEPS_SESSIONS = "KillMode=process"

const UNIT = /^(ExecStart=)(.*?)( (?:daemon start|--web)(?: .*)?)$/m
const PLIST =
  /(<key>ProgramArguments<\/key>\s*<array>\s*)(<string>[\s\S]*?<\/string>)(\s*<string>(?:daemon|--web)<\/string>)/
const RUN = /^(conhost\.exe --headless )(.*?)( daemon autostart run)$/

interface ServiceText {
  readonly invocation: readonly string[]
  with(invocation: readonly string[]): string
}

const keepingSessions = (text: string) =>
  UNIT.test(text) && !/^KillMode=/m.test(text) ? text.replace(UNIT, (exec) => `${exec}\n${KEEPS_SESSIONS}`) : text

export function readServiceText(text: string): ServiceText | null {
  const kinds: readonly [RegExp, (part: string) => string[], (argv: readonly string[]) => string][] = [
    [
      UNIT,
      (part) =>
        (part.match(/(?:'[^']*'|\\'|[^\s'])+/g) ?? []).map((arg) =>
          arg.replaceAll("'\\''", "\0").replaceAll("'", "").replaceAll("\0", "'"),
        ),
      (argv) => argv.map(shellQuote).join(" "),
    ],
    [
      PLIST,
      (part) => [...part.matchAll(/<string>([\s\S]*?)<\/string>/g)].map((m) => unxml(m[1] ?? "")),
      (argv) => argv.map((arg) => `<string>${xml(arg)}</string>`).join("\n    "),
    ],
    [
      RUN,
      (part) => (part.match(/"[^"]*"|\S+/g) ?? []).map((arg) => arg.replaceAll('"', "")),
      (argv) => argv.map(winQuote).join(" "),
    ],
  ]
  for (const [pattern, read, write] of kinds) {
    const found = pattern.exec(text)
    if (found)
      return {
        invocation: read(found[2] ?? ""),
        with: (argv) =>
          keepingSessions(text.replace(pattern, (_all, before, _old, after) => `${before}${write(argv)}${after}`)),
      }
  }
  return null
}

export function serviceInvocation(
  invocation: readonly string[],
  home: string = homedir(),
  platform: NodeJS.Platform = process.platform,
): readonly string[] {
  const store = join(home, ROVE_STATE_DIR_BASENAME, "core")
  const launcher = join(store, "rove")
  const stored = invocation.at(-1)?.startsWith(`${store}${sep}`) ?? false
  return stored && platform !== "win32" && existsSync(launcher) ? [launcher] : invocation
}

const run = (command: string, args: readonly string[]) =>
  spawnSync(command, args, { encoding: "utf8", windowsHide: true, timeout: 30_000 })

export function pointDaemonUnitAt(unit: readonly string[], invocation: readonly string[]): boolean {
  const names = daemonServiceNames(readRoveHomeDirEnv())
  const path = servicePath(names, "linux")
  if (unit[0] !== "--user" || unit.at(-1) !== names.unit || !path || !existsSync(path)) return false
  const text = readServiceText(readFileSync(path, "utf8"))
  if (!text) return false
  const next = text.with(serviceInvocation(invocation))
  if (next === readFileSync(path, "utf8")) return true
  writeTextAtomicSync(path, next)
  return run("systemctl", ["--user", "daemon-reload"]).status === 0
}

function outdated(named: readonly string[], core: DaemonCore): "gone" | "older" | null {
  if (named.length === 1 && existsSync(named[0] as string)) return null
  const version = versionOnDisk(named)
  if (version === null) return "gone"
  return isNewerSemver(core.version, version) ? "older" : null
}

export function adoptLoginServices(core: DaemonCore, platform: NodeJS.Platform = process.platform): readonly string[] {
  const home = readRoveHomeDirEnv()
  const adopted: string[] = []
  if (platform === "win32") {
    const { runValue } = daemonServiceNames(home)
    const listed = run("reg.exe", ["query", RUN_KEY, "/v", runValue]).stdout ?? ""
    const text = readServiceText(/REG_SZ\s+(.*?)\s*$/m.exec(listed)?.[1] ?? "")
    if (text && outdated(text.invocation, core)) {
      run("reg.exe", [
        "add",
        RUN_KEY,
        "/v",
        runValue,
        "/t",
        "REG_SZ",
        "/d",
        text.with(serviceInvocation(core.invocation)),
        "/f",
      ])
      adopted.push(runValue)
    }
    return adopted
  }
  for (const names of [daemonServiceNames(home), webServiceNames(home)]) {
    const path = servicePath(names, platform)
    if (!path || !existsSync(path)) continue
    const text = readServiceText(readFileSync(path, "utf8"))
    const why = text && outdated(text.invocation, core)
    if (!text || !why) continue
    writeTextAtomicSync(path, text.with(serviceInvocation(core.invocation)))
    adopted.push(path)
    const web = names.unit === webServiceNames(home).unit
    if (platform === "linux") {
      run("systemctl", ["--user", "daemon-reload"])
      const state = web && why === "gone" ? run("systemctl", ["--user", "is-active", names.unit]).stdout?.trim() : ""
      if (state === "activating" || state === "failed") run("systemctl", ["--user", "restart", names.unit])
    } else if (web && why === "gone") {
      const domain = `gui/${process.getuid?.() ?? 0}`
      if (run("launchctl", ["bootout", `${domain}/${names.label}`]).status === 0)
        run("launchctl", ["bootstrap", domain, path])
    }
  }
  return adopted
}
