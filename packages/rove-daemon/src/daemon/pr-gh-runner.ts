import { execFile, spawn } from "node:child_process"
import { existsSync } from "node:fs"
import os from "node:os"
import { decodeCapturedChunks } from "./poll-scheduling.ts"
import type { GhPrView, PrUrlRunner, PrViewResult, PrViewRunner } from "./pr-status-collector.ts"
import type { DaemonRuntimeAdapter } from "./runtime.ts"

export const PR_VIEW_TIMEOUT_MS = 10_000

const PR_STATE_RANK: Record<string, number> = { OPEN: 2, MERGED: 1, CLOSED: 1 }

export function pickPr(views: readonly GhPrView[]): GhPrView | undefined {
  let best: GhPrView | undefined
  let bestRank = -1
  for (const view of views) {
    const rank = PR_STATE_RANK[(view.state ?? "").toUpperCase()] ?? 0
    if (rank > bestRank) {
      best = view
      bestRank = rank
    }
  }
  return best
}

export interface GhSpawnResult {
  readonly status: number | null
  readonly stdout: string
  readonly stderr: string
  readonly spawnError: boolean
  readonly cwdMissing: boolean
}

export function spawnGh(args: readonly string[], cwd: string, signal: AbortSignal): Promise<GhSpawnResult> {
  return new Promise((resolve) => {
    const outChunks: (Buffer | string)[] = []
    const errChunks: (Buffer | string)[] = []
    let settled = false
    const finish = (status: number | null, spawnError: boolean): void => {
      if (settled) return
      settled = true
      const cwdMissing = spawnError && !existsSync(cwd)
      resolve({
        status,
        stdout: decodeCapturedChunks(outChunks),
        stderr: decodeCapturedChunks(errChunks),
        spawnError,
        cwdMissing,
      })
    }
    const child = spawn("gh", args.slice(), {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      signal,
      killSignal: "SIGKILL",
    })
    child.stdout?.on("data", (chunk: Buffer | string) => {
      outChunks.push(chunk)
    })
    child.stderr?.on("data", (chunk: Buffer | string) => {
      errChunks.push(chunk)
    })
    child.on("error", () => finish(null, !signal.aborted))
    child.on("close", (code) => finish(code, false))
  })
}

type GhFailureClassifier = DaemonRuntimeAdapter["prStatus"]["classify"]

async function ghJson(
  classify: GhFailureClassifier,
  args: readonly string[],
  cwd: string,
): Promise<{ json: unknown } | PrViewResult> {
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, PR_VIEW_TIMEOUT_MS)
  try {
    const res = await spawnGh(args, cwd, controller.signal)
    if (res.status === 0 && !timedOut) {
      try {
        return { json: JSON.parse(res.stdout) }
      } catch {
        return classify({ parseError: true }) as PrViewResult
      }
    }
    return classify({
      spawnError: res.spawnError,
      cwdMissing: res.cwdMissing,
      timedOut,
      exitCode: res.status,
      stderr: res.stderr,
    }) as PrViewResult
  } finally {
    clearTimeout(timer)
  }
}

export function makeGhPrViewRunner(classify: GhFailureClassifier, viewFields: string): PrViewRunner {
  const gh = (args: readonly string[], cwd: string) => ghJson(classify, args, cwd)
  const pick = (json: unknown): PrViewResult => {
    const picked = Array.isArray(json) ? pickPr(json as GhPrView[]) : undefined
    return picked ? { kind: "pr", view: picked } : { kind: "empty" }
  }
  return async (worktreePath, branch, pinned) => {
    const byBranch = await gh(["pr", "list", "--head", branch, "--state", "all", "--json", viewFields], worktreePath)
    if (!("json" in byBranch)) return byBranch
    const listed = pick(byBranch.json)
    if (listed.kind === "pr") return listed
    const held: GhPrView[] = []
    if (pinned !== undefined) {
      const byNumber = await gh(["pr", "view", String(pinned), "--json", viewFields], worktreePath)
      if (!("json" in byNumber)) return byNumber
      const view = byNumber.json as GhPrView
      if ((view.state ?? "").toUpperCase() === "OPEN") return pick([view])
      held.push(view)
    }
    const head = await gitHead(worktreePath)
    if (!head) return pick(held)
    const bySha = await gh(
      [
        "pr",
        "list",
        "--search",
        head,
        "--state",
        "all",
        "--json",
        viewFields.includes("headRefOid") ? viewFields : `${viewFields},headRefOid`,
      ],
      worktreePath,
    )
    if (!("json" in bySha)) return held.length > 0 ? pick(held) : bySha
    const hits = Array.isArray(bySha.json) ? bySha.json.filter((v: GhPrView) => v.headRefOid === head) : []
    return pick([...hits, ...held])
  }
}

export function makeGhPrUrlRunner(classify: GhFailureClassifier, viewFields: string): PrUrlRunner {
  return async (url) => {
    const res = await ghJson(classify, ["pr", "view", url, "--json", viewFields], os.homedir())
    if (!("json" in res)) return res
    if (!res.json || typeof res.json !== "object" || Array.isArray(res.json)) {
      return classify({ parseError: true }) as PrViewResult
    }
    return { kind: "pr", view: res.json as GhPrView }
  }
}

function gitHead(cwd: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile("git", ["rev-parse", "HEAD"], { cwd, timeout: PR_VIEW_TIMEOUT_MS }, (err, stdout) => {
      const sha = String(stdout).trim()
      resolve(!err && /^[0-9a-f]{40,64}$/.test(sha) ? sha : undefined)
    })
  })
}
