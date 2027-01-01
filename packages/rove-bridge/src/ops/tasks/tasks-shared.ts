import { execFile } from "node:child_process"
import { existsSync, mkdirSync, statSync } from "node:fs"
import { dirname } from "node:path"
import { sendFileToMachine } from "@sma1lboy/rove-client/machines/send-file.ts"
import { promptAttachmentsDir } from "@sma1lboy/rove-core/env.ts"
import { autoMachineFor, requireMachine } from "@sma1lboy/rove-core/machines/forward.ts"
import { repoIdentity } from "@sma1lboy/rove-core/machines/repo-identity.ts"
import { cloneDirFor, parseRepoRef } from "@sma1lboy/rove-core/machines/repo-ref.ts"
import { isUlid } from "@sma1lboy/rove-core/orchestrator/index/ulid.ts"
import { resolvePreferredVendor, setLastActiveVendor } from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import { getSavedRepos } from "@sma1lboy/rove-core/state/repos/repos.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import {
  cloneRepo,
  deriveFolderName,
  findAvailableFolderName,
  resolveCloneTarget,
  validateCloneTarget,
  validateGitUrl,
} from "@sma1lboy/rove-core/worktree/clone.ts"
import {
  getCurrentBranch,
  listLocalBranches,
  validateRepoPath,
} from "@sma1lboy/rove-core/worktree/git-snapshot-async.ts"
import { repoIdOf } from "@sma1lboy/rove-daemon/repo-id.ts"
import { knownEngineRows } from "../../rove-ops-engines.ts"
import { BridgeError } from "../../transport/protocol.ts"
import { absPath, isAbsPath, optText } from "../args.ts"
import { copyThere } from "../files/attachments.ts"
import type { Args, OpContext } from "../types.ts"

export const taskOpDeps = {
  savedRepos: (): readonly string[] => getSavedRepos(),
  rememberEngine: (engine: string): void => setLastActiveVendor(engine as VendorId),
  preferredEngine: (): string => resolvePreferredVendor(),
  listLocalBranches: listLocalBranches as (repo: string) => string[] | Promise<string[]>,
  getCurrentBranch: getCurrentBranch as (repo: string) => string | null | Promise<string | null>,
  validateRepoPath: validateRepoPath as (repo: string) => string | null | Promise<string | null>,
  isDirectory: (path: string): boolean => {
    try {
      return statSync(path).isDirectory()
    } catch {
      return false
    }
  },
  autoMachine: (repo: string, baseBranch?: string): Promise<string | undefined> =>
    autoMachineFor({ repo, ...(baseBranch ? { "base-branch": baseBranch } : {}) }).catch(() => undefined),
  cloneRepo,
  managedClone: (url: string): { dir: string; ready: boolean } | null => {
    const ref = parseRepoRef(url)
    if (ref.kind !== "id") return null
    const dir = cloneDirFor(ref.id)
    if (repoIdentity(dir)) return { dir, ready: true }
    mkdirSync(dirname(dir), { recursive: true })
    return { dir, ready: false }
  },
  validateGitUrl,
  validateCloneTarget,
  resolveCloneTarget,
  findAvailableFolderName,
  deriveFolderName,
  gh: runGh,
  repoId: (path: string): string | undefined => repoIdOf(path),
  fetchPullHead,
  attachmentsDir: promptAttachmentsDir,
  isHere: existsSync as (path: string) => boolean,
  sendToMachine: (alias: string, path: string): Promise<string> => sendFileToMachine(requireMachine(alias), path),
}

export async function promptOn(alias: string, prompt: string, mayBeThere?: (path: string) => boolean): Promise<string> {
  const dir = taskOpDeps.attachmentsDir()
  const refs = [...prompt.matchAll(/^(?:images|pdf|files)\[\d+\]: (.+)$/gm)].filter(
    (m) => dirname(m[1] as string) === dir && !mayBeThere?.(m[1] as string),
  )
  let out = prompt
  for (const path of new Set(refs.map((m) => m[1] as string))) {
    out = out.replaceAll(path, await copyThere(taskOpDeps, alias, path))
  }
  return out
}

const GIT_REF = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,99}$/
const EFFORT_LEVEL = /^[a-z0-9][a-z0-9-]{0,19}$/
const ENGINE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const FOLDER = /^[A-Za-z0-9_.][A-Za-z0-9._-]{0,99}$/

export function gitRef(args: Args, name: string): string {
  const v = args[name]
  if (
    typeof v !== "string" ||
    !GIT_REF.test(v) ||
    v.includes("..") ||
    v.includes("//") ||
    v.includes("/.") ||
    v.endsWith("/") ||
    v.endsWith(".") ||
    v.endsWith(".lock")
  ) {
    throw new BridgeError("BAD_ARGS", `${name} is not a valid git ref name`)
  }
  return v
}

export function optGitRef(args: Args, name: string): string | undefined {
  const v = args[name]
  return v === undefined || v === null || v === "" ? undefined : gitRef(args, name)
}

export function model(args: Args, name = "model"): string {
  const v = args[name]
  if (typeof v !== "string" || !MODEL.test(v)) throw new BridgeError("BAD_ARGS", `${name} is not a model id`)
  return v
}

export function optModel(args: Args, name = "model"): string | undefined {
  const v = args[name]
  return v === undefined || v === null || v === "" ? undefined : model(args, name)
}

export function effortLevel(args: Args, name = "level"): string {
  const v = args[name]
  if (typeof v !== "string" || !EFFORT_LEVEL.test(v))
    throw new BridgeError("BAD_ARGS", `${name} is not an effort level`)
  return v
}

export function optEffort(args: Args, name = "effort"): string | undefined {
  const v = args[name]
  return v === undefined || v === null || v === "" ? undefined : effortLevel(args, name)
}

function isKnownEngine(id: string): boolean {
  return knownEngineRows().some((row) => row.id === id)
}

function checkEngineShape(id: unknown, name: string): string {
  if (typeof id !== "string" || !ENGINE_ID.test(id)) throw new BridgeError("BAD_ARGS", `${name} is not an engine id`)
  return id
}

export function engineId(args: Args, name: string): string {
  const id = checkEngineShape(args[name], name)
  if (!isKnownEngine(id)) throw new BridgeError("UNKNOWN_ENGINE", `${name} ${id} is not a known engine`)
  return id
}

export const FANOUT_CAP = 10

export function newTaskIds(args: Args): string | undefined {
  const ids = optText(args, "ids", FANOUT_CAP * 27)
  if (ids && !ids.split(",").every(isUlid)) throw new BridgeError("BAD_ARGS", "ids are ULIDs, comma-separated")
  return ids
}

export function parseAgents(args: Args, name = "agents"): Array<{ id: string; n: number }> {
  const raw = args[name]
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 300)
    throw new BridgeError("BAD_ARGS", `${name} must be engine:count pairs like claude:2,codex:1`)
  const plan: Array<{ id: string; n: number }> = []
  let total = 0
  for (const part of raw.split(",")) {
    const m = /^([^:]+):(\d{1,2})$/.exec(part)
    if (!m) throw new BridgeError("BAD_ARGS", `${name} entry "${part}" must be engine:count`)
    const id = checkEngineShape(m[1], name)
    const n = Number.parseInt(m[2] as string, 10)
    if (n < 1) throw new BridgeError("BAD_ARGS", `${name} count for ${id} must be at least 1`)
    if (plan.some((p) => p.id === id)) throw new BridgeError("BAD_ARGS", `${name} names ${id} twice`)
    total += n
    if (total > FANOUT_CAP) throw new BridgeError("BAD_ARGS", `${name} asks for more than ${FANOUT_CAP} agents`)
    plan.push({ id, n })
  }
  return plan
}

export function agentPins(
  args: Args,
  name: "agentModels" | "agentEfforts",
  plan: ReadonlyArray<{ id: string }> | undefined,
): string | undefined {
  const raw = args[name]
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== "object" || Array.isArray(raw))
    throw new BridgeError("BAD_ARGS", `${name} must map engine to value`)
  const pairs: string[] = []
  for (const [engine, value] of Object.entries(raw as Args)) {
    if (value === undefined || value === null || value === "") continue
    if (!plan?.some((p) => p.id === engine)) throw new BridgeError("BAD_ARGS", `${name} names ${engine}, not in agents`)
    const checked = name === "agentModels" ? model({ value }, "value") : effortLevel({ value }, "value")
    pairs.push(`${engine}=${checked}`)
  }
  return pairs.length > 0 ? pairs.join(",") : undefined
}

export function checkAgentEngines(plan: ReadonlyArray<{ id: string }>): void {
  for (const { id } of plan) {
    if (!isKnownEngine(id)) throw new BridgeError("UNKNOWN_ENGINE", `agents engine ${id} is not a known engine`)
  }
}

export async function knownRepo(args: Args, ctx: OpContext, name = "repo"): Promise<string> {
  const repo = absPath(args, name)
  if (taskOpDeps.savedRepos().includes(repo)) return repo
  const { tasks } = await ctx.api.rpc<{ tasks: ReadonlyArray<{ repo: string }> }>("task.list", { fields: ["repo"] })
  if (!tasks.some((t) => t.repo === repo)) throw new BridgeError("UNKNOWN_REPO", `${repo} is not a known project`)
  return repo
}

export type GhResult = { ok: true; stdout: string } | { ok: false; reason: "missing" | "unauthenticated" | "failed" }

function runGh(args: readonly string[], timeoutMs: number): Promise<GhResult> {
  const { promise, resolve } = Promise.withResolvers<GhResult>()
  execFile(
    "gh",
    [...args],
    { timeout: timeoutMs, maxBuffer: 8_000_000, env: { ...process.env, GH_PROMPT_DISABLED: "1", NO_COLOR: "1" } },
    (err, stdout, stderr) => {
      if (!err) return resolve({ ok: true, stdout })
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return resolve({ ok: false, reason: "missing" })
      const signedOut = /gh auth login|not logged in|authentication/i.test(stderr)
      resolve({ ok: false, reason: signedOut ? "unauthenticated" : "failed" })
    },
  )
  return promise
}

function fetchPullHead(
  repo: string,
  number: number,
): Promise<{ ok: true; ref: string } | { ok: false; error: string }> {
  const { promise, resolve } = Promise.withResolvers<{ ok: true; ref: string } | { ok: false; error: string }>()
  const ref = `refs/rove/pr/${number}`
  execFile(
    "git",
    ["-C", repo, "fetch", "--no-tags", "--quiet", "origin", `+refs/pull/${number}/head:${ref}`],
    { timeout: 60_000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } },
    (err, _stdout, stderr) =>
      resolve(err ? { ok: false, error: stderr.trim() || String(err.message) } : { ok: true, ref }),
  )
  return promise
}

const SHORTHAND = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/

async function githubCloneUrl(shorthand: string): Promise<string> {
  const name = shorthand.replace(/\.git$/i, "")
  const protocol = await taskOpDeps.gh(["config", "get", "git_protocol"], 3000)
  return protocol.ok && protocol.stdout.trim() === "ssh"
    ? `git@github.com:${name}.git`
    : `https://github.com/${name}.git`
}

interface CloneTarget {
  readonly url: string
  readonly dir: string
  readonly ready: boolean
}

export async function cloneTargets(args: Args, cap: number): Promise<CloneTarget[]> {
  const raw = args.clones
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw) || raw.length > cap)
    throw new BridgeError("BAD_ARGS", `clones must be a list of at most ${cap}`)
  return Promise.all(
    raw.map(async (ref) => {
      const url = await cloneSource({ url: ref })
      const problem = taskOpDeps.validateGitUrl(url)
      if (problem) throw new BridgeError("BAD_ARGS", problem)
      const managed = taskOpDeps.managedClone(url)
      if (!managed) throw new BridgeError("BAD_ARGS", `clones takes a repo id or a git URL: ${url}`)
      return { url, ...managed }
    }),
  )
}

export function waitingClones(targets: readonly CloneTarget[]): Array<{ url: string; dir: string }> {
  return targets.filter((c) => !c.ready).map(({ url, dir }) => ({ url, dir }))
}

export async function cloneSource(args: Args): Promise<string> {
  const raw = typeof args.url === "string" ? args.url.trim() : ""
  if (SHORTHAND.test(raw) && !/\/\.+(git)?$/i.test(raw)) return cloneUrl({ url: await githubCloneUrl(raw) })
  return cloneUrl(args)
}

const REPO_ID =
  /^(?:[A-Za-z0-9][A-Za-z0-9.-]*\.[A-Za-z0-9.-]+(?:\/[A-Za-z0-9._-]+){2,}|[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100})$/

export function remoteRepoRef(args: Args, name = "repo"): string {
  const v = args[name]
  if (typeof v === "string" && isAbsPath(v, "win32") && !v.includes("\0")) return v
  if (typeof v === "string" && REPO_ID.test(v)) return v
  try {
    return cloneUrl(args, name)
  } catch {
    throw new BridgeError(
      "BAD_ARGS",
      `${name} must be an absolute path or a repo id (owner/name, host/owner/name, or a clone URL)`,
    )
  }
}

const URL_SCHEME = /^(https?|ssh|git):\/\/[A-Za-z0-9[]\S*$/i
const URL_SCP = /^[A-Za-z0-9._-]+@[A-Za-z0-9][A-Za-z0-9.-]*:\S+$/

export function cloneUrl(args: Args, name = "url"): string {
  const v = args[name]
  if (typeof v !== "string") throw new BridgeError("BAD_ARGS", `${name} must be a git URL`)
  const url = v.trim()
  const lower = url.toLowerCase()
  if (
    url.length === 0 ||
    url.length > 2000 ||
    url.startsWith("-") ||
    lower.startsWith("ext::") ||
    lower.startsWith("fd::") ||
    lower.startsWith("file:") ||
    url.includes("@-") ||
    /\p{Cc}/u.test(url) ||
    !(URL_SCHEME.test(url) || URL_SCP.test(url))
  ) {
    throw new BridgeError("BAD_ARGS", `${name} must be an https, http, ssh or git URL (or user@host:path)`)
  }
  return url
}

export function cloneFolder(folder: string): string {
  if (!FOLDER.test(folder) || /^\.+$/.test(folder) || folder === ".git") {
    throw new BridgeError("BAD_ARGS", "folder must be one plain directory name")
  }
  return folder
}
