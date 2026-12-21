import { ApiError } from "@sma1lboy/rove-core/lib/pure/api-error.ts"
import { forwardVerb, requireMachine } from "@sma1lboy/rove-core/machines/forward.ts"
import { type MachineEntry, dedupeMachines, listMachines } from "@sma1lboy/rove-core/machines/registry.ts"
import type { ApiEnvelope } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { DeviceLogin, spawnGhLogin } from "./login.ts"
import { GH_ENV, GITHUB_HOST, type RunTool, runTool } from "./run-tool.ts"
import { type GithubStatus, githubStatus } from "./status.ts"

const GH_MS = 15_000
const TOKEN_SHAPE = /^[A-Za-z0-9_]{20,255}$/

async function setupGit(run: RunTool): Promise<void> {
  await run("gh", ["auth", "setup-git", "--hostname", GITHUB_HOST], { timeoutMs: GH_MS, env: GH_ENV })
}

async function finishLogin(syncOthers: boolean, run: RunTool = runTool): Promise<void> {
  await setupGit(run)
  if (!syncOthers) return
  const token = await readHubToken(run).catch(() => null)
  if (!token) return
  await autoSyncSignedOut(token)
}

export const deviceLogin = new DeviceLogin({ spawn: spawnGhLogin, finish: (syncOthers) => finishLogin(syncOthers) })

export const localStatus = (run?: RunTool): Promise<GithubStatus> =>
  githubStatus({ ...(run ? { run } : {}), login: () => deviceLogin.state() })

export async function readHubToken(run: RunTool = runTool): Promise<string> {
  const res = await run("gh", ["auth", "token", "--hostname", GITHUB_HOST], { timeoutMs: GH_MS, env: GH_ENV })
  const token = res.stdout.trim()
  if (res.missing) throw new ApiError("gh is not installed on this machine", "GITHUB_GH_MISSING")
  if (res.code !== 0 || !token) {
    throw new ApiError("this machine is not signed in to GitHub", "GITHUB_SIGNED_OUT", {
      hint: "connect GitHub here first (`rove api github-login`)",
    })
  }
  return token
}

const scrub = (text: string, token: string): string => text.split(token).join("***").trim().slice(0, 300)

export async function applyToken(token: string, run: RunTool = runTool): Promise<GithubStatus> {
  if (!TOKEN_SHAPE.test(token)) throw new ApiError("the token is not a GitHub token", "BAD_FLAG")
  const res = await run("gh", ["auth", "login", "--with-token", "--hostname", GITHUB_HOST], {
    timeoutMs: GH_MS,
    env: GH_ENV,
    input: `${token}\n`,
  })
  if (res.missing) throw new ApiError("gh is not installed on this machine", "GITHUB_GH_MISSING")
  if (res.code !== 0) {
    throw new ApiError(
      `gh refused the token: ${scrub(res.stderr || res.stdout, token) || "no output"}`,
      "GITHUB_LOGIN_FAILED",
    )
  }
  await setupGit(run)
  return localStatus(run)
}

export async function logoutGithub(run: RunTool = runTool): Promise<GithubStatus> {
  const before = await localStatus(run)
  if (!before.account) throw new ApiError("this machine is not signed in to GitHub", "GITHUB_SIGNED_OUT")
  const res = await run("gh", ["auth", "logout", "--hostname", GITHUB_HOST, "--user", before.account], {
    timeoutMs: GH_MS,
    env: GH_ENV,
  })
  if (res.code !== 0) {
    throw new ApiError(
      `gh could not sign out: ${(res.stderr || res.stdout).trim().slice(0, 300)}`,
      "GITHUB_LOGOUT_FAILED",
    )
  }
  return localStatus(run)
}

type Forward = typeof forwardVerb

function unwrap(envelope: ApiEnvelope): unknown {
  if (envelope.ok) return envelope.result
  const { message, code, ...data } = envelope.error
  throw new ApiError(message, code, data)
}

export async function syncTo(alias: string, token: string, forward: Forward = forwardVerb): Promise<GithubStatus> {
  const envelope = await forward(requireMachine(alias), "github-apply", { token })
  return unwrap(envelope) as GithubStatus
}

export async function autoSyncSignedOut(
  token: string,
  forward: Forward = forwardVerb,
  machines: readonly MachineEntry[] = dedupeMachines(listMachines()),
): Promise<string[]> {
  const synced: string[] = []
  await Promise.allSettled(
    machines.map(async (entry) => {
      const status = unwrap(await forward(entry, "github-status", {})) as GithubStatus
      if (!status.gh || status.account || status.authDetail) return
      unwrap(await forward(entry, "github-apply", { token }))
      synced.push(entry.alias)
    }),
  )
  return synced
}
