import { existsSync, readFileSync } from "node:fs"
import { delimiter } from "node:path"
import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import { firstOnPath } from "@sma1lboy/rove-daemon/daemon/worktree/git-binary.ts"
import { probe } from "./probe.ts"

export interface SystemFacts {
  readonly platform: NodeJS.Platform
  readonly root: boolean
  readonly osRelease: string
  readonly has: (program: string) => boolean
  readonly exists: (path: string) => boolean
}

export interface GitInstall {
  readonly command?: string
  readonly system?: "nixos" | "immutable" | "unknown"
}

const PASSWORD_PROBE_MS = 5000
const MAC_COMMAND = "xcode-select --install"
const WINDOWS_GIT_COMMAND = "winget install --id Git.Git -e --source winget"
export const WINDOWS_NODE_COMMAND = "winget install --id OpenJS.NodeJS.LTS -e --source winget"

interface PackageManager {
  readonly program: string
  readonly systems: readonly string[]
  readonly install: (facts: SystemFacts) => readonly string[]
}

const PACKAGE_MANAGERS: readonly PackageManager[] = [
  {
    program: "apt-get",
    systems: ["debian", "ubuntu"],
    install: () => ["apt-get update", "apt-get install -y git"],
  },
  { program: "dnf", systems: ["fedora", "rhel", "centos"], install: () => ["dnf install -y git"] },
  {
    program: "pacman",
    systems: ["arch"],
    install: ({ exists }) => [
      `pacman ${exists("/var/lib/pacman/sync/core.db") ? "-S" : "-Syu"} --needed --noconfirm git`,
    ],
  },
  { program: "zypper", systems: ["suse", "opensuse"], install: () => ["zypper --non-interactive install git"] },
  { program: "apk", systems: ["alpine"], install: () => ["apk add git"] },
]

function readOsRelease(): string {
  for (const file of ["/etc/os-release", "/usr/lib/os-release"]) {
    try {
      return readFileSync(file, "utf8")
    } catch {}
  }
  return ""
}

export function systemFacts(env: NodeJS.ProcessEnv = process.env): SystemFacts {
  const path = [env.PATH ?? "", "/usr/sbin", "/sbin"].join(delimiter)
  return {
    platform: process.platform,
    root: process.getuid?.() === 0,
    osRelease: process.platform === "linux" ? readOsRelease() : "",
    has: (program) => firstOnPath(program, path) !== null,
    exists: existsSync,
  }
}

function osField(osRelease: string, name: string): string {
  const line = osRelease.split("\n").find((row) => row.startsWith(`${name}=`))
  return (line?.slice(name.length + 1) ?? "").replaceAll(/["'\r]/g, "").toLowerCase()
}

const mayRun = new Map<string, Promise<boolean>>()

export async function installsWithoutPassword(facts: SystemFacts = systemFacts()): Promise<boolean> {
  if (facts.root) return true
  const helper = rootHelper(facts)
  if (!helper) return false
  const known = mayRun.get(helper)
  if (known) return known
  const asked = probe(helper, ["-n", "true"], PASSWORD_PROBE_MS).then(
    ({ code }) => code === 0,
    () => false,
  )
  mayRun.set(helper, asked)
  return asked
}

const rootHelper = (facts: SystemFacts): string | undefined => ["sudo", "doas"].find(facts.has)

function asRoot(commands: readonly string[], facts: SystemFacts): string {
  if (facts.root) return commands.join("; ")
  const helper = rootHelper(facts)
  if (helper) return commands.map((command) => `${helper} ${command}`).join("; ")
  return `su - -c '${commands.join("; ")}'`
}

function linuxInstall(facts: SystemFacts): GitInstall {
  const id = osField(facts.osRelease, "ID")
  if (id === "nixos") return { system: "nixos" }
  if (facts.exists("/run/ostree-booted"))
    return {
      system: "immutable",
      ...(facts.has("rpm-ostree") ? { command: asRoot(["rpm-ostree install git"], facts) } : {}),
    }
  if (facts.has("transactional-update"))
    return { system: "immutable", command: asRoot(["transactional-update pkg install git"], facts) }
  if (id === "steamos") return { system: "immutable" }
  const family = [id, ...osField(facts.osRelease, "ID_LIKE").split(" ")]
  const here = PACKAGE_MANAGERS.filter(({ program }) => facts.has(program))
  const manager = here.find(({ systems }) => systems.some((name) => family.includes(name))) ?? here[0]
  return manager ? { command: asRoot(manager.install(facts), facts) } : { system: "unknown" }
}

export function gitInstall(facts: SystemFacts = systemFacts()): GitInstall {
  if (facts.platform === "darwin") return { command: MAC_COMMAND }
  if (facts.platform === "win32") return { command: WINDOWS_GIT_COMMAND }
  return facts.platform === "linux" ? linuxInstall(facts) : { system: "unknown" }
}

export function gitInstallAdvice(facts: SystemFacts = systemFacts()): string {
  const { command, system } = gitInstall(facts)
  if (facts.platform === "darwin") return t("doctor.fix.gitActionMac")
  if (facts.platform === "win32") return t("doctor.fix.gitActionWindows", { command: WINDOWS_GIT_COMMAND })
  if (system === "nixos") return t("doctor.fix.gitActionNixos")
  if (system === "immutable")
    return command ? t("doctor.fix.gitActionImmutable", { command }) : t("doctor.fix.gitActionReadOnly")
  return command ?? t("doctor.fix.gitAction")
}
