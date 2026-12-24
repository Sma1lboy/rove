import { createHash } from "node:crypto"
import path from "node:path"
import {
  type CheckpointRecord,
  type RewindFile,
  type RewindOwner,
  type RewindPlan,
  type RewindRequest,
  follows,
} from "@sma1lboy/rove-daemon/daemon/contracts/checkpoint-contracts.ts"
import { CheckpointError } from "../checkpoint-error.ts"
import { GITLINK, type RewindGit, chunks, must, oneCase, read, readOr, treeEntries } from "./git-read.ts"
import { bothSides, summary } from "./large-files.ts"
import { type Notes, type Snapshot, statesAt } from "./notes.ts"
import { lfsCopies } from "./work-folder.ts"

export interface TreeChange {
  readonly path: string
  readonly from: string | null
  readonly to: string | null
}

const NOTHING = "000000"
const DIFFS_AT_ONCE = 8

export async function treeChanges(g: RewindGit, from: string, to: string): Promise<TreeChange[]> {
  if (from === to) return []
  const parts = (await read(g, ["diff-tree", "-r", "-z", "--raw", "--no-renames", "--no-abbrev", from, to])).split("\0")
  const changes: TreeChange[] = []
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const [oldMode = "", newMode = "", oldSha = "", newSha = ""] = (parts[i] ?? "").slice(1).split(" ")
    if (oldMode === GITLINK || newMode === GITLINK) continue
    changes.push({
      path: parts[i + 1] ?? "",
      from: oldMode === NOTHING ? null : `${oldMode} ${oldSha}`,
      to: newMode === NOTHING ? null : `${newMode} ${newSha}`,
    })
  }
  return changes
}

export type Toucher = "mine" | "mixed" | "hand" | "other"

export function toucherOf(by: readonly string[] | undefined, req: RewindRequest): Toucher {
  if (!by) return req.shared ? "other" : "mixed"
  if (by.length === 0) return "hand"
  return by.every((who) => who === req.who) ? "mine" : "other"
}

export function combine(a: Toucher | undefined, b: Toucher): Toucher {
  if (!a || a === b) return b
  return a === "other" || b === "other" ? "other" : "mixed"
}

async function touchers(
  g: RewindGit,
  trail: readonly CheckpointRecord[],
  now: string,
  req: RewindRequest,
): Promise<Map<string, Toucher>> {
  const steps = [
    ...trail.map((c, i) => ({ tree: c.tree, by: follows(trail[i - 1], c) ? c.by : undefined })),
    { tree: now, by: req.running },
  ]
  const intervals = steps.slice(1).flatMap((step, i) => {
    const from = steps[i]?.tree
    return from && from !== step.tree ? [{ from, to: step.tree, toucher: toucherOf(step.by, req) }] : []
  })
  const seen = new Map<string, Toucher>()
  for (const batch of chunks(intervals, DIFFS_AT_ONCE)) {
    const diffs = await Promise.all(batch.map((step) => treeChanges(g, step.from, step.to)))
    diffs.forEach((diff, i) => {
      const toucher = batch[i]?.toucher
      if (toucher) for (const change of diff) seen.set(change.path, combine(seen.get(change.path), toucher))
    })
  }
  return seen
}

export async function baseOf(g: RewindGit, record: CheckpointRecord): Promise<string> {
  const base = (await readOr(g, ["rev-parse", "--verify", "-q", `${record.commit}^1`])).trim()
  return base === record.notes ? "" : base
}

async function pulledIn(g: RewindGit, target: CheckpointRecord, head: string): Promise<Map<string, string | null>> {
  const base = await baseOf(g, target)
  if (!head || !base || base === head) return new Map()
  for (const upstream of ["origin/HEAD", "origin/main", "origin/master"]) {
    const [before, after] = await Promise.all(
      [base, head].map(async (commit) => (await readOr(g, ["merge-base", commit, upstream])).trim()),
    )
    if (!before || !after) continue
    return new Map((await treeChanges(g, before, after)).map((change) => [change.path, change.to]))
  }
  return new Map()
}

function ancestors(file: string): string[] {
  const dirs: string[] = []
  for (let dir = path.posix.dirname(file); dir !== "."; dir = path.posix.dirname(dir)) dirs.push(dir)
  return dirs
}

const IN_THE_WAY = `for f; do p=$f; while :; do
if [ -L "$p" ] || [ -e "$p" ]; then
if [ "$p" = "$f" ] || [ -L "$p" ] || [ ! -d "$p" ]; then printf "%s\\0" "$f"; fi; break; fi
case $p in */*) p=\${p%/*} ;; *) break ;; esac
done; done`

function under(listed: readonly string[], same: (name: string) => string) {
  const onDisk = new Set(listed.map((entry) => same(entry.replace(/\/$/, ""))))
  const above = new Set([...onDisk].flatMap(ancestors))
  return {
    at: (file: string) => onDisk.has(same(file)) || above.has(same(file)),
    inside: (file: string) => ancestors(same(file)).some((dir) => onDisk.has(dir)),
  }
}

export async function sameName(g: RewindGit): Promise<(name: string) => string> {
  const blind = (await readOr(g, ["config", "--type=bool", "core.ignorecase"])).trim() === "true"
  return blind ? oneCase : (name) => name
}

const reposIn = async (g: RewindGit, tree: string): Promise<string[]> => [...(await linksIn(g, tree)).keys()]

const linksIn = async (g: RewindGit, tree: string): Promise<Map<string, string>> =>
  new Map((await treeEntries(g, tree)).filter(({ mode }) => mode === GITLINK).map(({ path, sha }) => [path, sha]))

async function hiddenNow(g: RewindGit, now: Snapshot, gone: readonly string[]): Promise<Set<string>> {
  if (gone.length === 0) return new Set()
  const [listed, links, same] = await Promise.all([
    read(g, ["ls-files", "-o", "-i", "--exclude-standard", "--directory", "-z"]),
    reposIn(g, now.tree),
    sameName(g),
  ])
  const ignored = under(listed.split("\0").filter(Boolean), same)
  const nested = under([...links, ...now.skipped, ...now.large], same)
  const hits = new Set(gone.filter((file) => ignored.at(file) || nested.at(file) || nested.inside(file)))
  const near = gone.filter((file) => !hits.has(file) && ignored.inside(file))
  for (const batch of chunks(near)) {
    const found = await g.exec.run(["sh", "-c", IN_THE_WAY, "sh", ...batch], { cwd: g.cwd })
    must(found, "looking for ignored files")
    for (const file of found.stdout.split("\0")) if (file) hits.add(file)
  }
  return hits
}

async function hiddenThen(
  g: RewindGit,
  tree: string,
  notes: Notes | undefined,
  created: readonly string[],
): Promise<Set<string>> {
  if (!notes || created.length === 0) return new Set(created)
  const there = under([...notes.there, ...(await reposIn(g, tree))], await sameName(g))
  return new Set(created.filter((file) => there.at(file) || there.inside(file)))
}

async function unsavedOnOneSide(
  g: RewindGit,
  now: Snapshot,
  notes: Notes | undefined,
  changed: readonly string[],
): Promise<Set<string>> {
  if (changed.length === 0 || (now.large.length === 0 && !notes?.there.length)) return new Set()
  const same = await sameName(g)
  const unsaved = new Set([...now.large, ...(notes?.there ?? []).map((name) => name.replace(/\/$/, ""))].map(same))
  return new Set(changed.filter((file) => unsaved.has(same(file))))
}

async function onlyStaged(
  g: RewindGit,
  now: Snapshot & { readonly head: string },
  target: Notes | undefined,
): Promise<Set<string>> {
  const unlike = async (tree: string | undefined) =>
    tree ? new Set((await treeChanges(g, now.staged, tree)).map((change) => change.path)) : undefined
  const [head, disk, then] = await Promise.all([unlike(now.head), unlike(now.tree), unlike(target?.staged)])
  return new Set([...(disk ?? [])].filter((file) => head?.has(file) !== false && then?.has(file) !== false))
}

async function withoutCopies(
  g: RewindGit,
  target: CheckpointRecord,
  notes: Notes | undefined,
  back: readonly string[],
): Promise<Set<string>> {
  const large = back.filter((file) => notes?.shapes.get(file) === "lfs")
  if (large.length === 0) return new Set()
  const copies = await lfsCopies(g, await statesAt(g, target.tree, notes, large))
  return new Set(large.filter((file) => !copies.has(file)))
}

async function lineCounts(g: RewindGit, from: string, to: string): Promise<Map<string, [number, number]>> {
  const counts = new Map<string, [number, number]>()
  const out = await readOr(g, ["diff-tree", "-r", "-z", "--numstat", "--no-renames", from, to])
  for (const row of out.split("\0")) {
    const [added, removed, ...file] = row.split("\t")
    if (file.length > 0 && added !== "-") counts.set(file.join("\t"), [Number(added), Number(removed)])
  }
  return counts
}

async function commitsSince(g: RewindGit, target: CheckpointRecord): Promise<{ commits: number; pushed: number }> {
  const base = await baseOf(g, target)
  const range = base ? `${base}..HEAD` : "HEAD"
  const [all, local] = await Promise.all([
    readOr(g, ["rev-list", "--count", range]),
    readOr(g, ["rev-list", "--count", range, "--not", "--remotes"]),
  ])
  const commits = Number(all) || 0
  return { commits, pushed: commits - (Number(local) || 0) }
}

export function findTarget(all: readonly CheckpointRecord[], taskId: string, req: RewindRequest) {
  const target = all.find((c) => c.n === req.to)
  if (!target) throw new CheckpointError("CHECKPOINT_NOT_FOUND", `task ${taskId} has no checkpoint ${req.to}`)
  const cutOff = target.wrote ? { ...target, tree: target.wrote } : undefined
  const after = req.undo ? (all.find((c) => c.kind === "rewind" && c.of === req.to) ?? cutOff) : undefined
  if (req.undo && !after)
    throw new CheckpointError("CHECKPOINT_NOT_FOUND", `checkpoint ${req.to} is not the start of a rewind`)
  return { target, after }
}

export async function drawPlan(
  g: RewindGit,
  all: readonly CheckpointRecord[],
  taskId: string,
  req: RewindRequest,
  now: Snapshot & { readonly head: string },
  notes: Notes | undefined,
): Promise<RewindPlan> {
  const { target, after } = findTarget(all, taskId, req)
  const whole = req.who === undefined
  const undone = after && new Set((await treeChanges(g, target.tree, after.tree)).map((change) => change.path))
  const changes = (await treeChanges(g, target.tree, now.tree)).filter((change) => !undone || undone.has(change.path))
  const paths = (pick: (change: TreeChange) => boolean) => changes.filter(pick).map((change) => change.path)
  const since = after ?? target
  const created = paths((change) => change.from === null)
  const [seen, pulled, inTheWay, before, unsaved, missing, staged, counts, history, linksThen, linksNow] =
    await Promise.all([
      whole ? new Map<string, Toucher>() : touchers(g, [since, ...all.filter((c) => c.n > since.n)], now.tree, req),
      whole ? new Map<string, string | null>() : pulledIn(g, since, now.head),
      hiddenNow(
        g,
        now,
        paths((change) => change.to === null),
      ),
      hiddenThen(g, target.tree, notes, created),
      unsavedOnOneSide(
        g,
        now,
        notes,
        paths(() => true),
      ),
      withoutCopies(
        g,
        target,
        notes,
        paths((change) => change.from !== null),
      ),
      onlyStaged(g, now, notes),
      lineCounts(g, target.tree, now.tree),
      commitsSince(g, target),
      linksIn(g, target.tree),
      linksIn(g, now.tree),
    ])
  const relinked = [...new Set([...linksThen.keys(), ...linksNow.keys()])].filter(
    (link) => linksThen.get(link) !== linksNow.get(link),
  )
  const listed = relinked.some((link) => linksThen.has(link) !== linksNow.has(link))
  const ownerOf = (change: TreeChange): RewindOwner => {
    if (inTheWay.has(change.path) || before.has(change.path) || unsaved.has(change.path)) return "ignored"
    if (listed && change.path === ".gitmodules") return "ignored"
    if (missing.has(change.path)) return "missing"
    if (whole) return "mine"
    if (pulled.has(change.path) && pulled.get(change.path) === change.to) return "upstream"
    return seen.get(change.path) ?? (undone ? "mine" : "mixed")
  }
  const token = createHash("sha256").update(`${target.commit}\0${req.undo ? "undo" : ""}`)
  const files = changes.map((change): RewindFile => {
    const owner = ownerOf(change)
    const [added, removed] = counts.get(change.path) ?? []
    if (owner === "hand" || owner === "mixed") token.update(`\0${change.path}\0${owner}\0${change.to}`)
    const reverts = owner === "mine" || owner === "mixed" || (owner === "hand" && req.includeHand === true)
    return {
      path: change.path,
      change: change.from === null ? "added" : change.to === null ? "deleted" : "modified",
      owner,
      reverts,
      ...(reverts && staged.has(change.path) ? { staged: true } : {}),
      ...(added !== undefined && removed !== undefined ? { added, removed } : {}),
    }
  })
  const large = bothSides(summary(now.large), target.large)
  const cut = all.findLast((c) => c.kind === "undo" || c.kind === "rewind")
  return {
    target,
    token: token.digest("hex").slice(0, 16),
    files,
    ...history,
    ...(notes ? {} : { old: true }),
    ...(large ? { large } : {}),
    ...(relinked.length > 0 ? { repos: relinked } : {}),
    ...(cut?.kind === "undo" ? { cut: cut.n } : {}),
  }
}
