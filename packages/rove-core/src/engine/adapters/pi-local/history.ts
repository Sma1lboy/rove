import { readdir, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import { realPathOrSelf } from "../../../lib/node/real-path.ts"
import type { EngineHistoryReader } from "../../core/registry.ts"
import { userHome, vendorAgentDir } from "../../core/vendor-home.ts"
import { readTextFileIfRegular } from "../../history/file-bounds.ts"
import { fullHistory, readJsonlWindow } from "../../history/history-window.ts"
import { scanJsonlFromEnd } from "../../history/transcript-tail.ts"
import { parsePiSessionRaw, piContextFromRecord, piFold } from "./history-parse.ts"
import { ompSubagentRootId } from "./subagents.ts"

export type PiStoreVendor = "pi" | "omp"

export interface PiHistoryDeps {
  home(): string
  env(name: string): string | undefined
  tmpdir(): string
  realpath(p: string): string
  readdir(p: string): Promise<readonly string[]>
  stat(p: string): Promise<{ readonly mtimeMs: number; readonly isFile: boolean } | null>
  readFile(p: string): Promise<string | null>
}

const defaultPiHistoryDeps: PiHistoryDeps = {
  home: () => userHome(),
  env: (name) => process.env[name],
  tmpdir: () => tmpdir(),
  realpath: realPathOrSelf,
  readdir: async (p) => readdir(p),
  stat: async (p) => {
    try {
      const s = await stat(p)
      return { mtimeMs: s.mtimeMs, isFile: s.isFile() }
    } catch {
      return null
    }
  },
  readFile: (p) => readTextFileIfRegular(p),
}

interface PiSessionPath {
  readonly sessionId: string
  readonly path: string
}

interface PiSessionFile extends PiSessionPath {
  readonly mtimeMs: number
}

function piSessionsRoot(vendor: PiStoreVendor, deps: PiHistoryDeps = defaultPiHistoryDeps): string {
  return path.join(vendorAgentDir(vendor, { env: deps.env, home: deps.home }), "sessions")
}

function encodeAbsolute(p: string): string {
  return `--${p.replace(/^[/\\]/, "").replace(/[/\\:]/g, "-")}--`
}

function encodeRelative(prefix: string, relative: string): string {
  const encoded = relative.replace(/[/\\:]/g, "-")
  if (!encoded) return prefix
  return prefix.endsWith("-") ? `${prefix}${encoded}` : `${prefix}-${encoded}`
}

function within(root: string, p: string): string | null {
  const rel = path.relative(root, p)
  if (rel === "") return ""
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null
  return rel
}

export function sessionDirNamesForWorktree(
  vendor: PiStoreVendor,
  worktree: string,
  deps: PiHistoryDeps = defaultPiHistoryDeps,
): readonly string[] {
  const resolved = deps.realpath(worktree)
  const names: string[] = []
  const add = (name: string) => {
    if (!names.includes(name)) names.push(name)
  }
  if (vendor === "omp") {
    const home = within(deps.realpath(deps.home()), resolved)
    if (home !== null) add(encodeRelative("-", home))
    const temp = within(deps.realpath(deps.tmpdir()), resolved)
    if (temp !== null) add(encodeRelative("-tmp", temp))
  }
  add(encodeAbsolute(resolved))
  return names
}

export function sessionIdFromFileName(fileName: string): string | null {
  if (!fileName.endsWith(".jsonl")) return null
  const base = fileName.slice(0, -".jsonl".length)
  const separator = base.lastIndexOf("_")
  const id = separator >= 0 ? base.slice(separator + 1) : base
  return id.length > 0 ? id : null
}

async function worktreeSessionPaths(
  vendor: PiStoreVendor,
  worktree: string,
  deps: PiHistoryDeps = defaultPiHistoryDeps,
): Promise<readonly PiSessionPath[]> {
  const root = piSessionsRoot(vendor, deps)
  const out: PiSessionPath[] = []
  for (const dirName of sessionDirNamesForWorktree(vendor, worktree, deps)) {
    const dir = path.join(root, dirName)
    let entries: readonly string[]
    try {
      entries = await deps.readdir(dir)
    } catch {
      continue
    }
    for (const entry of entries) {
      const sessionId = sessionIdFromFileName(entry)
      if (sessionId) out.push({ sessionId, path: path.join(dir, entry) })
    }
  }
  return out
}

async function worktreeSessionFiles(
  vendor: PiStoreVendor,
  worktree: string,
  deps: PiHistoryDeps = defaultPiHistoryDeps,
): Promise<readonly PiSessionFile[]> {
  const out: PiSessionFile[] = []
  for (const file of await worktreeSessionPaths(vendor, worktree, deps)) {
    const info = await deps.stat(file.path)
    if (info?.isFile) out.push({ ...file, mtimeMs: info.mtimeMs })
  }
  return out.sort((a, b) => a.mtimeMs - b.mtimeMs)
}

export async function listSessionIdsForWorktree(
  vendor: PiStoreVendor,
  worktree: string,
  deps: PiHistoryDeps = defaultPiHistoryDeps,
): Promise<readonly string[]> {
  return (await worktreeSessionFiles(vendor, worktree, deps)).map((f) => f.sessionId)
}

export async function latestTranscriptMtimeForWorktree(
  vendor: PiStoreVendor,
  worktree: string,
  deps: PiHistoryDeps = defaultPiHistoryDeps,
): Promise<number> {
  return (await worktreeSessionFiles(vendor, worktree, deps)).at(-1)?.mtimeMs ?? 0
}

export async function transcriptPath(
  vendor: PiStoreVendor,
  sessionId: string,
  worktree: string,
  deps: PiHistoryDeps = defaultPiHistoryDeps,
): Promise<string | null> {
  const files = await worktreeSessionFiles(vendor, worktree, deps)
  return files.find((f) => f.sessionId === sessionId)?.path ?? null
}

export async function findSessionFile(
  vendor: PiStoreVendor,
  sessionId: string,
  deps: PiHistoryDeps = defaultPiHistoryDeps,
): Promise<string | null> {
  const root = piSessionsRoot(vendor, deps)
  let dirs: readonly string[]
  try {
    dirs = await deps.readdir(root)
  } catch {
    return null
  }
  for (const dir of dirs) {
    let entries: readonly string[]
    try {
      entries = await deps.readdir(path.join(root, dir))
    } catch {
      continue
    }
    const match = entries.find((entry) => sessionIdFromFileName(entry) === sessionId)
    if (match) return path.join(root, dir, match)
  }
  return null
}

export async function readHistory(
  vendor: PiStoreVendor,
  sessionId: string,
  deps: PiHistoryDeps = defaultPiHistoryDeps,
): Promise<readonly Message[]> {
  const file = await findSessionFile(vendor, sessionId, deps)
  if (!file) return []
  const raw = await deps.readFile(file)
  if (raw === null)
    return deps === defaultPiHistoryDeps ? (await readJsonlWindow(file, piFold(sessionId), { limit: 50 })).messages : []
  return parsePiSessionRaw(file, raw, sessionId).messages
}

function piFamilyHistoryReader(vendor: PiStoreVendor): EngineHistoryReader {
  return {
    listSessionIdsForWorktree: (worktree) => listSessionIdsForWorktree(vendor, worktree),
    readHistory: (sessionId) => readHistory(vendor, sessionId),
    readHistoryWindow: async (sessionId, range) => {
      const file = await findSessionFile(vendor, sessionId)
      return file ? readJsonlWindow(file, piFold(sessionId), range) : fullHistory([], range)
    },
    readUsageSnapshot: async (sessionId) => {
      const file = await findSessionFile(vendor, sessionId)
      if (!file) return undefined
      return (await scanJsonlFromEnd(file, piContextFromRecord)).value
    },
    transcriptPath: (sessionId, worktree) => transcriptPath(vendor, sessionId, worktree),
    latestTranscriptMtimeForWorktree: (worktree) => latestTranscriptMtimeForWorktree(vendor, worktree),
  }
}

export const piHistoryReader = piFamilyHistoryReader("pi")
export const ompHistoryReader: EngineHistoryReader = {
  ...piFamilyHistoryReader("omp"),
  subagentRootId: async (sessionId, worktree) =>
    ompSubagentRootId(sessionId, worktree, await worktreeSessionPaths("omp", worktree)),
}
