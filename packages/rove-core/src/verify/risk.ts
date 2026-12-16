import type { VerifyRiskLevel, VerifyRiskProfile, VerifyRiskSignal } from "./types.ts"

export interface DiffStatEntry {
  readonly path: string
  readonly added: number
  readonly deleted: number
}

const PACKAGING_PATTERNS = [
  /electron-builder\.(ya?ml|json)$/i,
  /(^|\/)package\.json$/,
  /(^|\/)scripts\/build\.(ts|mjs|js)$/,
  /(^|\/)Dockerfile$/i,
  /^\.github\/workflows\//,
]

const DAEMON_LIFECYCLE_PATTERNS = [
  /pty-(host|handoff|driver|server|child|attach)/i,
  /socket-guard|socket-path/i,
  /packages\/rove-daemon\//,
  /packages\/rove-bridge\/src\/(server|peer|admit|web-static|transcript-subs)/,
  /auth|token|session-revive|tab-revive/i,
]

const RUNTIME_PROBE_PATTERNS = [
  /ghostty|xterm|terminal-view|term-mount|term-copy|term-ghostty/i,
  /dictat|voice|asr_server|live\.py/i,
  /touch|mobile|safari|relay-shell|relay-cache/i,
  /workspace-view|rail-phone|tree-row-shell|row-view/i,
]

const GLOBAL_LISTENER_RE = /^\+(?!\+).*\b(window|document|globalThis)\.addEventListener\s*\(/
const DYNAMIC_LOAD_RE = /^\+(?!\+).*(\bimport\s*\(|new\s+(Shared|Service)?Worker\s*\()/
const CROSS_PLATFORM_RE = /^\+(?!\+).*(\bwin32\b|\bdarwin\b|AF_UNIX|\brenameSync\s*\(|\bfs\.rename\s*\()/
const LAYOUT_OR_PROVIDER_RE = /^\+(?!\+).*(Provider\b|<main\b|position:\s*["']?(absolute|fixed)|HEAD_FLOAT)/

function packageOf(filePath: string): string {
  const parts = filePath.split("/")
  if (parts[0] === "packages" && parts[1]) return `packages/${parts[1]}`
  if (parts[0] === "scripts") return "scripts"
  if (parts[0] === "docs") return "docs"
  return parts[0] || "."
}

function isSourcePath(filePath: string): boolean {
  if (filePath.startsWith(".changeset/") || filePath.startsWith("docs/")) return false
  if (/(^|\/)test\//.test(filePath) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(filePath)) return false
  return true
}

function parseAddedLinesByFile(diffText: string): Map<string, string[]> {
  const map = new Map<string, string[]>()
  let current = ""
  for (const line of diffText.split("\n")) {
    if (line.startsWith("+++ b/")) {
      current = line.slice(6).trim()
      if (!map.has(current)) map.set(current, [])
      continue
    }
    if (current && line.startsWith("+") && !line.startsWith("+++")) {
      map.get(current)?.push(line)
    }
  }
  return map
}

function matchAddedFiles(addedByFile: Map<string, string[]>, pattern: RegExp): string[] {
  const hits: string[] = []
  for (const [file, lines] of addedByFile) {
    if (!isSourcePath(file)) continue
    if (lines.some((line) => pattern.test(line))) hits.push(file)
  }
  return hits.sort()
}

function collectDiffRiskSignals(
  entries: readonly DiffStatEntry[],
  sourceEntries: readonly DiffStatEntry[],
  packagesTouched: readonly string[],
  sourceChurn: number,
  addedByFile: Map<string, string[]>,
): VerifyRiskSignal[] {
  const signals: VerifyRiskSignal[] = []
  const pushIf = (
    files: string[],
    code: VerifyRiskSignal["code"],
    weight: VerifyRiskSignal["weight"],
    detail: string,
  ) => {
    if (files.length > 0) signals.push({ code, weight, detail, files })
  }

  if (packagesTouched.length >= 2) {
    signals.push({
      code: "cross_package",
      weight: "high",
      detail: `Spans ${packagesTouched.length} packages: ${packagesTouched.join(", ")}`,
      files: sourceEntries.map((e) => e.path).slice(0, 8),
    })
  }
  if (sourceChurn >= 300) {
    signals.push({
      code: "large_diff",
      weight: sourceChurn >= 800 ? "high" : "medium",
      detail: `Large source diff (${sourceChurn} changed lines across ${sourceEntries.length} source files)`,
      files: sourceEntries.map((e) => e.path).slice(0, 8),
    })
  }

  pushIf(
    matchAddedFiles(addedByFile, GLOBAL_LISTENER_RE),
    "global_listener",
    "high",
    "Adds global event listener that may intercept unrelated callers or external bundles",
  )
  pushIf(
    matchAddedFiles(addedByFile, DYNAMIC_LOAD_RE),
    "dynamic_import_or_worker",
    "high",
    "Adds dynamic import() or Worker construction sensitive to relay/CSP/blob URLs",
  )
  pushIf(
    entries
      .map((e) => e.path)
      .filter((p) => PACKAGING_PATTERNS.some((re) => re.test(p)))
      .sort(),
    "packaging_or_build",
    "high",
    "Touches build, packaging, or distribution manifest",
  )
  pushIf(
    sourceEntries
      .map((e) => e.path)
      .filter((p) => DAEMON_LIFECYCLE_PATTERNS.some((re) => re.test(p)))
      .sort(),
    "daemon_or_pty_lifecycle",
    "high",
    "Touches daemon, bridge, auth, socket, or PTY lifecycle path",
  )
  pushIf(
    matchAddedFiles(addedByFile, CROSS_PLATFORM_RE),
    "cross_platform_path_or_ipc",
    "medium",
    "Adds OS-specific or atomic-rename IPC logic sensitive to win32/darwin differences",
  )
  pushIf(
    matchAddedFiles(addedByFile, LAYOUT_OR_PROVIDER_RE),
    "ui_layout_or_reconciliation",
    "medium",
    "Modifies provider wrapping, <main> branches, or floating layout positioning",
  )
  pushIf(
    sourceEntries
      .map((e) => e.path)
      .filter((p) => RUNTIME_PROBE_PATTERNS.some((re) => re.test(p)))
      .sort()
      .slice(0, 8),
    "runtime_probe_advised",
    "medium",
    "Touches terminal, voice, touch, or relay surfaces where live runtime probes add strong coverage",
  )
  return signals
}

function classifyRiskLevel(signals: readonly VerifyRiskSignal[], sourceChurn: number): VerifyRiskLevel {
  const highCount = signals.filter((s) => s.weight === "high").length
  const medCount = signals.filter((s) => s.weight === "medium").length
  if (highCount >= 2 || (highCount >= 1 && (sourceChurn >= 250 || medCount >= 2))) return "L2"
  if (highCount >= 1 || medCount >= 1 || sourceChurn >= 120) return "L1"
  return "L0"
}

export function analyzeDiffRisk(diffText: string, entries: readonly DiffStatEntry[]): VerifyRiskProfile {
  const sourceEntries = entries.filter((e) => isSourcePath(e.path))
  const insertions = entries.reduce((sum, e) => sum + e.added, 0)
  const deletions = entries.reduce((sum, e) => sum + e.deleted, 0)
  const packagesTouched = [...new Set(sourceEntries.map((e) => packageOf(e.path)))].sort()
  const sourceChurn = sourceEntries.reduce((sum, e) => sum + e.added + e.deleted, 0)
  const signals = collectDiffRiskSignals(
    entries,
    sourceEntries,
    packagesTouched,
    sourceChurn,
    parseAddedLinesByFile(diffText),
  )
  const level = classifyRiskLevel(signals, sourceChurn)
  return {
    level,
    shouldVerify: level !== "L0",
    filesChanged: entries.length,
    insertions,
    deletions,
    packagesTouched,
    signals,
  }
}

export function parseNumstat(raw: string): DiffStatEntry[] {
  const out: DiffStatEntry[] = []
  for (const line of raw.split("\n")) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const parts = trimmed.split("\t")
    if (parts.length < 3) continue
    const added = parts[0] === "-" ? 0 : Number.parseInt(parts[0] ?? "0", 10) || 0
    const deleted = parts[1] === "-" ? 0 : Number.parseInt(parts[1] ?? "0", 10) || 0
    const path = parts.slice(2).join("\t")
    out.push({ path, added, deleted })
  }
  return out
}
