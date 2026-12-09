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

export function analyzeDiffRisk(diffText: string, entries: readonly DiffStatEntry[]): VerifyRiskProfile {
  const sourceEntries = entries.filter((e) => isSourcePath(e.path))
  const insertions = entries.reduce((sum, e) => sum + e.added, 0)
  const deletions = entries.reduce((sum, e) => sum + e.deleted, 0)
  const packagesTouched = [...new Set(sourceEntries.map((e) => packageOf(e.path)))].sort()
  const addedByFile = parseAddedLinesByFile(diffText)
  const signals: VerifyRiskSignal[] = []

  if (packagesTouched.length >= 2) {
    signals.push({
      code: "cross_package",
      weight: "high",
      detail: `Spans ${packagesTouched.length} packages: ${packagesTouched.join(", ")}`,
      files: sourceEntries.map((e) => e.path).slice(0, 8),
    })
  }

  const sourceChurn = sourceEntries.reduce((sum, e) => sum + e.added + e.deleted, 0)
  if (sourceChurn >= 300) {
    signals.push({
      code: "large_diff",
      weight: sourceChurn >= 800 ? "high" : "medium",
      detail: `Large source diff (${sourceChurn} changed lines across ${sourceEntries.length} source files)`,
      files: sourceEntries.map((e) => e.path).slice(0, 8),
    })
  }

  const globalListenerFiles = matchAddedFiles(addedByFile, GLOBAL_LISTENER_RE)
  if (globalListenerFiles.length > 0) {
    signals.push({
      code: "global_listener",
      weight: "high",
      detail: "Adds global event listener that may intercept unrelated callers or external bundles",
      files: globalListenerFiles,
    })
  }

  const dynamicLoadFiles = matchAddedFiles(addedByFile, DYNAMIC_LOAD_RE)
  if (dynamicLoadFiles.length > 0) {
    signals.push({
      code: "dynamic_import_or_worker",
      weight: "high",
      detail: "Adds dynamic import() or Worker construction sensitive to relay/CSP/blob URLs",
      files: dynamicLoadFiles,
    })
  }

  const packagingFiles = entries.map((e) => e.path).filter((p) => PACKAGING_PATTERNS.some((re) => re.test(p)))
  if (packagingFiles.length > 0) {
    signals.push({
      code: "packaging_or_build",
      weight: "high",
      detail: "Touches build, packaging, or distribution manifest",
      files: packagingFiles.sort(),
    })
  }

  const daemonFiles = sourceEntries.map((e) => e.path).filter((p) => DAEMON_LIFECYCLE_PATTERNS.some((re) => re.test(p)))
  if (daemonFiles.length > 0) {
    signals.push({
      code: "daemon_or_pty_lifecycle",
      weight: "high",
      detail: "Touches daemon, bridge, auth, socket, or PTY lifecycle path",
      files: daemonFiles.sort(),
    })
  }

  const crossPlatformFiles = matchAddedFiles(addedByFile, CROSS_PLATFORM_RE)
  if (crossPlatformFiles.length > 0) {
    signals.push({
      code: "cross_platform_path_or_ipc",
      weight: "medium",
      detail: "Adds OS-specific or atomic-rename IPC logic sensitive to win32/darwin differences",
      files: crossPlatformFiles,
    })
  }

  const layoutFiles = matchAddedFiles(addedByFile, LAYOUT_OR_PROVIDER_RE)
  if (layoutFiles.length > 0) {
    signals.push({
      code: "ui_layout_or_reconciliation",
      weight: "medium",
      detail: "Modifies provider wrapping, <main> branches, or floating layout positioning",
      files: layoutFiles,
    })
  }

  const runtimeFiles = sourceEntries.map((e) => e.path).filter((p) => RUNTIME_PROBE_PATTERNS.some((re) => re.test(p)))
  if (runtimeFiles.length > 0) {
    signals.push({
      code: "runtime_probe_advised",
      weight: "medium",
      detail: "Touches terminal, voice, touch, or relay surfaces where live runtime probes add strong coverage",
      files: runtimeFiles.sort().slice(0, 8),
    })
  }

  const highCount = signals.filter((s) => s.weight === "high").length
  const medCount = signals.filter((s) => s.weight === "medium").length
  let level: VerifyRiskLevel = "L0"
  if (highCount >= 2 || (highCount >= 1 && (sourceChurn >= 250 || medCount >= 2))) {
    level = "L2"
  } else if (highCount >= 1 || medCount >= 1 || sourceChurn >= 120) {
    level = "L1"
  }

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
