import { execFile, spawn } from "node:child_process"
import { once } from "node:events"
import { existsSync, mkdtempSync, rmSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, normalize } from "node:path"
import { createInterface } from "node:readline"
import { promisify } from "node:util"
import { analyzeDiffRisk, parseNumstat } from "./risk.ts"

const execFileAsync = promisify(execFile)
const MAX_BUFFER = 32 * 1024 * 1024

export interface BranchTarget {
  readonly taskId: string
  readonly branch: string | null
  readonly headRef: string
  readonly worktreePath: string | null
}

type ExportedSymbol = { file: string; symbol: string }

export interface BranchManifest {
  readonly taskId: string
  readonly branch: string | null
  readonly headOid: string
  readonly dirty: boolean
  readonly files: readonly string[]
  readonly exportedSymbols: readonly ExportedSymbol[]
  readonly importedFiles: readonly string[]
  readonly packages: readonly string[]
  readonly loadListeners: readonly string[]
  readonly dynamicLoads: readonly string[]
  readonly packageImports: readonly string[]
  readonly packageNames: Record<string, string>
  readonly sideEffects: readonly string[]
}

export interface FileOverlapCollision {
  readonly tasks: readonly [string, string]
  readonly files: readonly string[]
}

export interface SemanticCollision {
  readonly kind: "symbol_import_drift" | "global_listener_vs_dynamic_load" | "shared_subsystem_mutation"
  readonly tasks: readonly [string, string]
  readonly detail: string
  readonly files: readonly string[]
}

export interface PairMergeProbe {
  readonly tasks: readonly [string, string]
  readonly mergeable: boolean
  readonly treeOid: string | null
  readonly conflictingFiles: readonly string[]
}

export interface BatchMergeResult {
  readonly baseOid: string
  readonly mergedTaskIds: readonly string[]
  readonly failedTaskId: string | null
  readonly treeOid: string | null
  readonly conflictingFiles: readonly string[]
}

export interface SpeculativeCheckResult {
  readonly command: string
  readonly ok: boolean
  readonly exitCode: number
  readonly timedOut: boolean
  readonly elapsedMs: number
  readonly outputTail: string
}

const EXPORT_RE =
  /^[+-].*\bexport\s+(?:default\s+)?(?:async\s+)?(?:function|class|interface|type|const|let|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/
const IMPORT_FROM_RE = /^\+(?!\+).*\bfrom\s+["']([^"']+)["']/

async function git(cwd: string, args: readonly string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", [...args], { cwd, maxBuffer: MAX_BUFFER })
  return stdout
}

function resolveRelativeImport(fromFile: string, specifier: string): string | null {
  if (!specifier.startsWith(".")) return null
  const baseDir = dirname(fromFile)
  return normalize(join(baseDir, specifier)).replace(/\\/g, "/")
}

function stripExt(filePath: string): string {
  return filePath.replace(/\.(tsx?|mts|cts|jsx?|mjs|cjs)$/, "")
}

function exportRecorder(symbols: ExportedSymbol[]) {
  const seen = new Set(symbols.map(({ file, symbol }) => `${file}::${symbol}`))
  return (file: string, line: string) => {
    const symbol = EXPORT_RE.exec(line)?.[1]
    if (!symbol || seen.has(`${file}::${symbol}`)) return
    seen.add(`${file}::${symbol}`)
    symbols.push({ file, symbol })
  }
}

export function extractSymbolsAndImports(diffText: string): {
  exportedSymbols: ExportedSymbol[]
  loadListeners: string[]
  packageImports: string[]
  importedFiles: string[]
} {
  const exported: ExportedSymbol[] = []
  const packageImports = new Set<string>()
  const loadListeners = new Set<string>()
  const imported = new Set<string>()
  const recordExport = exportRecorder(exported)
  let previous = ""
  let current = ""

  for (const line of diffText.split("\n")) {
    if (line.startsWith("diff --git ")) {
      previous = ""
      current = ""
      continue
    }
    if (line.startsWith("--- a/")) {
      previous = line.slice(6).trim()
      continue
    }
    if (line.startsWith("+++ b/")) {
      current = line.slice(6).trim()
      continue
    }
    const added = line.startsWith("+")
    const file = added ? current : previous
    if (!file || (!added && !line.startsWith("-"))) continue

    recordExport(file, line)
    if (!added) continue
    if (
      /^\+\s*(?!\/\/|\/\*)[^/]*\b(?:window|document|globalThis)\.addEventListener\s*\(\s*["'](?:error|unhandledrejection|vite:preloadError|messageerror)["']/.test(
        line,
      )
    )
      loadListeners.add(current)
    const imp = IMPORT_FROM_RE.exec(line)
    if (imp?.[1]) {
      const resolved = resolveRelativeImport(current, imp[1])
      if (resolved) imported.add(resolved)
      else packageImports.add(imp[1])
    }
  }

  return {
    loadListeners: [...loadListeners],
    packageImports: [...packageImports],
    exportedSymbols: exported,
    importedFiles: [...imported].sort(),
  }
}

async function streamRemovedExports(cwd: string, base: string, head: string, symbols: ExportedSymbol[]): Promise<void> {
  const args = ["diff", "--no-color", "--no-renames", "--diff-filter=D", base, head]
  const child = spawn("git", args, { cwd, stdio: ["ignore", "pipe", "pipe"] })
  let stderr = ""
  child.stderr.setEncoding("utf8").on("data", (chunk) => {
    stderr = (stderr + chunk).slice(-4096)
  })
  const recordExport = exportRecorder(symbols)
  const lines = createInterface({ input: child.stdout, crlfDelay: Number.POSITIVE_INFINITY })
  let file = ""
  lines.on("line", (line) => {
    if (line.startsWith("--- a/")) file = line.slice(6).trim()
    else if (line.startsWith("diff --git ")) file = ""
    else if (file && line.startsWith("-")) recordExport(file, line)
  })
  const [[code, signal]] = await Promise.all([once(child, "close"), once(lines, "close")])
  if (code !== 0) throw new Error(`git diff failed (${signal ?? code}): ${stderr.trim()}`)
}

export async function extractBranchManifest(
  repoRoot: string,
  target: BranchTarget,
  baseRef: string,
): Promise<BranchManifest> {
  const cwd = target.worktreePath && existsSync(target.worktreePath) ? target.worktreePath : repoRoot
  const headOid = (await git(cwd, ["rev-parse", `${target.headRef}^{commit}`])).trim()
  let mergeBase = baseRef
  try {
    const mb = (await git(cwd, ["merge-base", baseRef, headOid])).trim()
    if (mb) mergeBase = mb
  } catch {}

  const [numstat, diffText, statusText] = await Promise.all([
    git(cwd, ["diff", "--numstat", mergeBase, headOid]),
    git(cwd, ["diff", "--no-color", mergeBase, headOid]),
    target.worktreePath && existsSync(target.worktreePath)
      ? git(target.worktreePath, ["status", "--porcelain"]).catch(() => "")
      : Promise.resolve(""),
  ])

  const entries = parseNumstat(numstat)
  const risk = analyzeDiffRisk(diffText, entries)
  const { exportedSymbols, importedFiles, loadListeners, packageImports } = extractSymbolsAndImports(diffText)
  if (/^rename from /m.test(diffText)) await streamRemovedExports(cwd, mergeBase, headOid, exportedSymbols)
  const packageNames: Record<string, string> = {}
  const roots = new Set(exportedSymbols.map((e) => e.file.match(/^packages\/[^/]+(?=\/src\/)/)?.[0]))
  for (const root of roots) {
    if (!root) continue
    const raw = await git(cwd, ["show", `${headOid}:${root}/package.json`]).catch(() => null)
    if (!raw) continue
    let pkg: { name?: unknown; exports?: Record<string, unknown> }
    try {
      pkg = JSON.parse(raw)
    } catch {
      continue
    }
    if (typeof pkg?.name === "string" && pkg.exports?.["./*"] === "./src/*") packageNames[root] = pkg.name
  }
  const listeners = risk.signals.find((s) => s.code === "global_listener")?.files ?? []

  return {
    taskId: target.taskId,
    branch: target.branch,
    headOid,
    dirty: statusText.trim().length > 0,
    files: entries.map((e) => e.path).sort(),
    exportedSymbols,
    importedFiles,
    packages: [...risk.packagesTouched],
    loadListeners: loadListeners.filter((file) => listeners.includes(file)),
    dynamicLoads: risk.signals.find((s) => s.code === "dynamic_import_or_worker")?.files ?? [],
    packageImports,
    packageNames,
    sideEffects: risk.signals.map((s) => s.code),
  }
}

function importsOf(consumer: BranchManifest, producer: BranchManifest) {
  const files = new Set(consumer.importedFiles.map(stripExt))
  for (const [root, name] of Object.entries(producer.packageNames)) {
    for (const spec of consumer.packageImports) {
      if (spec.startsWith(`${name}/`)) files.add(stripExt(`${root}/src${spec.slice(name.length)}`))
    }
  }
  return files
}

function relatedLoads(a: BranchManifest, b: BranchManifest) {
  const hits = new Set<string>()
  for (const listener of a.loadListeners) {
    const root = listener.match(/^packages\/[^/]+\//)?.[0]
    if (!root) continue
    for (const load of b.dynamicLoads)
      if (load.startsWith(root)) {
        hits.add(listener)
        hits.add(load)
      }
  }
  return [...hits]
}

export function detectBranchCollisions(manifests: readonly BranchManifest[]): {
  fileOverlaps: FileOverlapCollision[]
  semanticCollisions: SemanticCollision[]
} {
  const fileOverlaps: FileOverlapCollision[] = []
  const semanticCollisions: SemanticCollision[] = []

  for (let i = 0; i < manifests.length; i++) {
    const a = manifests[i]
    if (!a) continue
    const aFiles = new Set(a.files)
    const aStemFiles = new Set(a.files.map(stripExt))

    const aEffects = new Set(a.sideEffects)
    const aPkgs = new Set(a.packages)

    for (let j = i + 1; j < manifests.length; j++) {
      const b = manifests[j]
      if (!b) continue
      const bFiles = new Set(b.files)
      const sharedFiles = a.files.filter((f) => bFiles.has(f))
      if (sharedFiles.length > 0) {
        fileOverlaps.push({ tasks: [a.taskId, b.taskId], files: sharedFiles })
      }

      const bStemFiles = new Set(b.files.map(stripExt))
      const aImports = importsOf(a, b)
      const bImports = importsOf(b, a)
      const bEffects = new Set(b.sideEffects)

      const aExportsUsedByB = a.exportedSymbols.filter((e) => bImports.has(stripExt(e.file)) && !bFiles.has(e.file))
      const bExportsUsedByA = b.exportedSymbols.filter((e) => aImports.has(stripExt(e.file)) && !aFiles.has(e.file))
      if (aExportsUsedByB.length > 0 || bExportsUsedByA.length > 0) {
        const hits = [...aExportsUsedByB, ...bExportsUsedByA]
        semanticCollisions.push({
          kind: "symbol_import_drift",
          tasks: [a.taskId, b.taskId],
          detail: `Exported symbol changes imported by sibling branch: ${hits
            .map((h) => `${h.symbol} (${h.file})`)
            .slice(0, 5)
            .join(", ")}`,
          files: [...new Set(hits.map((h) => h.file))],
        })
      }

      const sharedPkgs = b.packages.filter((p) => aPkgs.has(p) && p.startsWith("packages/"))
      const files = [...new Set([...relatedLoads(a, b), ...relatedLoads(b, a)])]
      if (files.length) {
        semanticCollisions.push({
          kind: "global_listener_vs_dynamic_load",
          tasks: [a.taskId, b.taskId],
          detail: "Global error listener paired with dynamic import/Worker in the same package",
          files,
        })
      }

      const bothTouchCoreSubsystem =
        sharedFiles.length === 0 &&
        sharedPkgs.length > 0 &&
        ((aEffects.has("daemon_or_pty_lifecycle") && bEffects.has("daemon_or_pty_lifecycle")) ||
          (aEffects.has("packaging_or_build") && bEffects.has("packaging_or_build")))
      if (bothTouchCoreSubsystem && ![...aStemFiles].some((f) => bStemFiles.has(f))) {
        semanticCollisions.push({
          kind: "shared_subsystem_mutation",
          tasks: [a.taskId, b.taskId],
          detail: `Concurrent lifecycle/packaging mutations in ${sharedPkgs.join(", ")}`,
          files: [...new Set([...a.files, ...b.files])].slice(0, 8),
        })
      }
    }
  }

  return { fileOverlaps, semanticCollisions }
}

export function parseMergeTreeOutput(stdout: string): { treeOid: string | null; conflictingFiles: string[] } {
  const lines = stdout.split("\n")
  const treeOid = lines[0]?.trim() || null
  const files = new Set<string>()
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i] ?? ""
    if (line.trim() === "") break
    files.add(line.trim())
  }
  return { treeOid, conflictingFiles: [...files].sort() }
}

export async function probeMergeTree(
  repoRoot: string,
  mergeBase: string,
  refA: string,
  refB: string,
): Promise<{ mergeable: boolean; treeOid: string | null; conflictingFiles: string[] }> {
  const args = ["merge-tree", "--write-tree", "--name-only", "--no-messages", "--merge-base", mergeBase, refA, refB]
  try {
    const stdout = await git(repoRoot, args)
    const { treeOid } = parseMergeTreeOutput(stdout)
    return { mergeable: Boolean(treeOid), treeOid, conflictingFiles: [] }
  } catch (err) {
    const e = err as { stdout?: string; code?: number }
    const { conflictingFiles } = parseMergeTreeOutput(e.stdout ?? "")
    return { mergeable: false, treeOid: null, conflictingFiles }
  }
}

export async function probeBatchSpeculativeMerge(
  repoRoot: string,
  baseRef: string,
  manifests: readonly BranchManifest[],
): Promise<{ pairs: PairMergeProbe[]; batch: BatchMergeResult }> {
  const baseOid = (await git(repoRoot, ["rev-parse", `${baseRef}^{commit}`])).trim()
  const pairs: PairMergeProbe[] = []

  for (let i = 0; i < manifests.length; i++) {
    const a = manifests[i]
    if (!a) continue
    const aFiles = new Set(a.files)
    for (let j = i + 1; j < manifests.length; j++) {
      const b = manifests[j]
      if (!b) continue
      if (!b.files.some((f) => aFiles.has(f))) continue
      const res = await probeMergeTree(repoRoot, baseOid, a.headOid, b.headOid)
      pairs.push({
        tasks: [a.taskId, b.taskId],
        mergeable: res.mergeable,
        treeOid: res.treeOid,
        conflictingFiles: res.conflictingFiles,
      })
    }
  }

  let current = baseOid
  const mergedTaskIds: string[] = []
  let failedTaskId: string | null = null
  let conflictingFiles: string[] = []

  for (const m of manifests) {
    let branchBase = baseOid
    try {
      const mb = (await git(repoRoot, ["merge-base", baseOid, m.headOid])).trim()
      if (mb) branchBase = mb
    } catch {}
    const res = await probeMergeTree(repoRoot, branchBase, current, m.headOid)
    if (!res.mergeable || !res.treeOid) {
      failedTaskId = m.taskId
      conflictingFiles = res.conflictingFiles
      break
    }
    const commit = ["commit-tree", res.treeOid, "-p", baseOid, "-m", "rove merge check"]
    current = (await git(repoRoot, ["-c", "user.name=Rove", "-c", "user.email=rove@localhost", ...commit])).trim()
    mergedTaskIds.push(m.taskId)
  }

  return {
    pairs,
    batch: {
      baseOid,
      mergedTaskIds,
      failedTaskId,
      treeOid: failedTaskId ? null : (await git(repoRoot, ["rev-parse", `${current}^{tree}`])).trim(),
      conflictingFiles,
    },
  }
}

export async function runSpeculativeTreeCheck(
  repoRoot: string,
  treeOid: string,
  command: string,
  timeoutMs = 180_000,
): Promise<SpeculativeCheckResult> {
  const scratch = mkdtempSync(join(tmpdir(), "rove-speculative-"))
  const start = Date.now()
  try {
    await new Promise<void>((resolve, reject) => {
      const arch = spawn("git", ["archive", treeOid], { cwd: repoRoot, stdio: ["ignore", "pipe", "pipe"] })
      const untar = spawn("tar", ["-x", "-C", scratch], { stdio: ["pipe", "ignore", "pipe"] })
      arch.stdout.pipe(untar.stdin)
      let errText = ""
      arch.stderr.on("data", (d: Buffer) => {
        errText += d.toString("utf8")
      })
      untar.stderr.on("data", (d: Buffer) => {
        errText += d.toString("utf8")
      })
      untar.on("error", reject)
      arch.on("error", reject)
      untar.on("close", (code) => {
        if (code === 0) resolve()
        else reject(new Error(`failed to materialize speculative tree ${treeOid}: ${errText.trim()}`))
      })
    })

    const nm = join(repoRoot, "node_modules")
    if (existsSync(nm) && !existsSync(join(scratch, "node_modules"))) {
      symlinkSync(nm, join(scratch, "node_modules"))
    }

    const res = await new Promise<{ exitCode: number; timedOut: boolean; output: string }>((resolve, reject) => {
      const child = spawn("sh", ["-c", command], { cwd: scratch, stdio: ["ignore", "pipe", "pipe"] })
      const chunks: Buffer[] = []
      let timedOut = false
      let killTimer: ReturnType<typeof setTimeout> | null = null
      const timer = setTimeout(() => {
        timedOut = true
        child.kill("SIGTERM")
        killTimer = setTimeout(() => child.kill("SIGKILL"), 3_000)
      }, timeoutMs)

      child.stdout.on("data", (d: Buffer) => chunks.push(d))
      child.stderr.on("data", (d: Buffer) => chunks.push(d))
      child.on("error", (err) => {
        clearTimeout(timer)
        if (killTimer) clearTimeout(killTimer)
        reject(err)
      })
      child.on("close", (code) => {
        clearTimeout(timer)
        if (killTimer) clearTimeout(killTimer)
        resolve({
          exitCode: code ?? 1,
          timedOut,
          output: Buffer.concat(chunks).toString("utf8"),
        })
      })
    })

    return {
      command,
      ok: !res.timedOut && res.exitCode === 0,
      exitCode: res.exitCode,
      timedOut: res.timedOut,
      elapsedMs: Date.now() - start,
      outputTail: res.output.trim().slice(-2000),
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}
