import { spawnSync } from "node:child_process"

export function pickDistro(listOutput, override) {
  if (override) return override
  const names = listOutput
    .replace(/\0/g, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  return names.find((n) => !n.startsWith("docker-desktop")) ?? null
}

export function wslDistro() {
  const r = spawnSync("wsl.exe", ["-l", "-q"], { encoding: "utf16le" })
  if (r.status !== 0 || r.error) return null
  return pickDistro(r.stdout, process.env.ROVE_WSL_DISTRO)
}

export function toWslPath(winPath) {
  const m = winPath.replace(/\\/g, "/").match(/^([A-Za-z]):\/?(.*)$/)
  if (!m) throw new Error(`not a drive path: ${winPath}`)
  return `/mnt/${m[1].toLowerCase()}/${m[2]}`.replace(/\/$/, "")
}

export function wslScript({ name, gitDir, ref, touchedFile, jobs, full = false }) {
  const repo = `$HOME/.cache/rove-pre-pr/${name}`
  return [
    "set -e",
    `mkdir -p ${repo}`,
    `cd ${repo}`,
    "[ -d .git ] || git init -q",
    `git fetch --quiet --no-tags ${toWslPath(gitDir)} +${ref}:refs/remotes/win/head`,
    "git checkout --quiet --force --detach refs/remotes/win/head",
    "git clean -fdq",
    "bun install --frozen-lockfile",
    `node scripts/pre-pr.mjs --suites-only --touched-file ${toWslPath(touchedFile)} --jobs ${jobs}${full ? " --full" : ""}`,
  ].join("; ")
}
