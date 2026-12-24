import { appendFile, writeFile } from "node:fs/promises"
import path from "node:path"
import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { unlessLost } from "@sma1lboy/rove-core/exec/few-at-once.ts"
import { CheckpointError } from "../checkpoint-error.ts"
import type { GitRunOpts, GitRunResult } from "../git.ts"

export interface RewindGit {
  readonly deps: { runGit(exec: ExecHost, args: readonly string[], opts: GitRunOpts): Promise<GitRunResult> }
  readonly exec: ExecHost
  readonly cwd: string
}

export interface TreeEntry {
  readonly mode: string
  readonly sha: string
  readonly path: string
  readonly size?: number
}

export const GITLINK = "160000"
export const LINK = "120000"
const PATHS_AT_ONCE = 200

export function chunks<T>(items: readonly T[], size: number = PATHS_AT_ONCE): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size))
}

export function must(out: { exitCode: number; stderr: string }, what: string): void {
  if (out.exitCode !== 0) throw new CheckpointError("CHECKPOINT_FAILED", `${what} failed: ${out.stderr.trim()}`)
}

export async function read(g: RewindGit, args: readonly string[]): Promise<string> {
  const out = await g.deps.runGit(g.exec, args, { cwd: g.cwd, allowFail: true, readOnly: true })
  must(out, `git ${args[0]}`)
  return out.stdout
}

export const readOr = (g: RewindGit, args: readonly string[]): Promise<string> => read(g, args).catch(unlessLost(""))

export async function shell(
  g: RewindGit,
  what: string,
  script: string,
  args: readonly string[] = [],
  env?: Record<string, string>,
): Promise<string> {
  const out = await g.exec.run(["sh", "-c", script, "sh", ...args], { cwd: g.cwd, ...(env ? { env } : {}) })
  must(out, what)
  return out.stdout
}

export async function putText(g: RewindGit, file: string, records: readonly string[], more = false): Promise<void> {
  if (!g.exec.isRemote) {
    const text = records.map((record) => `${record}\0`).join("")
    await (more ? appendFile : writeFile)(path.resolve(g.cwd, file), text)
    return
  }
  const script = `f=$1; shift; printf '%s\\0' "$@" ${more ? ">>" : ">"} "$f"`
  await shell(g, "writing a list", script, [file, ...records])
}

function parseEntries(text: string): TreeEntry[] {
  return text
    .split("\0")
    .filter(Boolean)
    .map((row) => {
      const tab = row.indexOf("\t")
      const [mode = "", , sha = "", size] = row.slice(0, tab).split(/ +/)
      return { mode, sha, path: row.slice(tab + 1), ...(size && size !== "-" ? { size: Number(size) } : {}) }
    })
}

export const treeEntries = async (g: RewindGit, tree: string, ...opts: readonly string[]): Promise<TreeEntry[]> =>
  parseEntries(await read(g, ["ls-tree", "-r", ...opts, "-z", tree]))

export async function entriesAt(g: RewindGit, tree: string, paths: readonly string[]): Promise<Map<string, TreeEntry>> {
  const found = new Map<string, TreeEntry>()
  const asked = new Set(paths)
  const list = ["--literal-pathspecs", "ls-tree", "-r", "-z", "--full-tree", tree, "--"]
  for (const batch of chunks(paths))
    for (const entry of parseEntries(await read(g, [...list, ...batch])))
      if (asked.has(entry.path)) found.set(entry.path, entry)
  return found
}

const KINDS =
  'for f; do if [ -L "$f" ]; then printf l; elif [ -f "$f" ]; then printf f; elif [ -e "$f" ]; then printf d; else printf -- -; fi; done'
const LINKS = 'for f; do printf %s "$(readlink "$f")" | git hash-object -w --stdin; done'
const ONE_BY_ONE = 'w=$1; shift; for f; do git hash-object $w --no-filters -- "$f" 2>/dev/null || echo "?"; done'

export const oneCase = (name: string): string => name.normalize("NFC").toLowerCase()

export type Found = string | "-" | "d" | "?"

export async function hashFiles(
  g: RewindGit,
  names: readonly string[],
  opts: { readonly save?: boolean } = {},
): Promise<Found[]> {
  const found: Found[] = []
  const save = opts.save ? ["-w"] : []
  for (const batch of chunks(names)) {
    const kinds = await shell(g, "looking at files", KINDS, batch)
    const files = batch.filter((_, i) => kinds[i] === "f")
    const links = batch.filter((_, i) => kinds[i] === "l")
    const lines = (text: string) => text.split("\n").filter(Boolean)
    let hashes: string[] = []
    if (files.length > 0) {
      const all = await g.deps.runGit(g.exec, ["hash-object", ...save, "--no-filters", "--", ...files], {
        cwd: g.cwd,
        allowFail: true,
      })
      hashes = lines(all.stdout)
      if (all.exitCode !== 0 || hashes.length !== files.length)
        hashes = lines(await shell(g, "hashing files", ONE_BY_ONE, [save.join(""), ...files]))
    }
    const targets = links.length > 0 ? lines(await shell(g, "reading links", LINKS, links)) : []
    const [nextFile, nextLink] = [hashes.values(), targets.values()]
    for (const kind of kinds)
      found.push(kind === "f" ? (nextFile.next().value ?? "?") : kind === "l" ? (nextLink.next().value ?? "?") : kind)
  }
  return found
}
