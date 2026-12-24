import { taskRows } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { repoIdLabel } from "@sma1lboy/rove-core/lib/pure/repo-label.ts"
import { normalizeRemoteUrl, repoIdentities } from "@sma1lboy/rove-core/machines/repo-identity.ts"
import {
  type Checkout,
  findCheckouts,
  isCleanCheckout,
  pickCheckout,
  primaryCheckouts,
  repoIdOf,
} from "@sma1lboy/rove-core/machines/repo-ref.ts"
import { getSavedRepos } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { isDirectory } from "../add/add-dir-session.ts"
import { daemonOf } from "../handlers/handler-helpers.ts"
import { refuseProject } from "../runtime/project-limit.ts"
import { ApiError, type VerbContext, type VerbSpec } from "./types.ts"

async function localCheckouts(ctx: VerbContext, withRoot: boolean): Promise<Checkout[]> {
  const tasks = await taskRows(daemonOf(ctx), ["repo"])
  const paths = [...new Set([...getSavedRepos(), ...tasks.map((t) => t.repo)])]
  return repoIdentities(paths, withRoot)
}

export async function resolveLocalRepo(
  ctx: VerbContext,
  want: { readonly origin?: string; readonly root?: string },
  allowFork = false,
): Promise<{ readonly repo: string | null; readonly fork?: string; readonly checkouts: string[]; searched: number }> {
  const candidates = await localCheckouts(ctx, want.root !== undefined)
  const matches = findCheckouts(want, candidates)
  const id = want.origin ?? (want.root ? `root:${want.root}` : "")
  const picked = pickCheckout(matches, {
    primary: primaryCheckouts()[id],
    allowFork,
    isClean: isCleanCheckout,
  })
  return {
    repo: picked.path,
    ...(picked.fork ? { fork: picked.fork } : {}),
    checkouts: matches.map((m) => m.path),
    searched: candidates.length,
  }
}

export const REPO_MATCH_VERB: VerbSpec = {
  name: "repo-match",
  brief: "Find this machine's checkout of a repo by origin, root commit or path.",
  group: "discover",
  summary:
    "Find this machine's checkout of a repo by identity: `--root` (its first commit) or `--origin` (normalized remote URL, `host/owner/name`). `--path` asks about one directory instead: { repo } is its repository root, or null with { folder: true } when it is a folder that is not a git repository (a session there runs in the folder itself). Several checkouts: the primary (`rove machine primary`) wins, else a clean one. A checkout with the same root but another origin is a fork and only matches with --allow-fork. Searches the saved repos and every task's repo. Returns { repo } (null when none matches), { fork } (a fork that was skipped), { checkouts } and { searched }.",
  flags: [
    {
      name: "origin",
      type: "string",
      placeholder: "URL",
      description: "Remote URL; any git form, compared normalized.",
    },
    { name: "root", type: "string", placeholder: "SHA", description: "The repo's root commit." },
    { name: "allow-fork", type: "bool", description: "Accept a fork (same root commit, other origin)." },
    {
      name: "path",
      type: "string",
      file: "project",
      placeholder: "DIR",
      description: "A directory on this machine: is it a git repository, a plain folder, or neither.",
    },
  ],
  handler: async (ctx) => {
    const path = ctx.args.str("path")
    if (path) {
      await refuseProject(ctx, path, "asks")
      const root = await ctx.runtime.resolveRepoRoot(path)
      const usable = await ctx.runtime.isUsableRepo(root)
      return {
        repo: usable ? root : null,
        folder: !usable && isDirectory(root),
        checkouts: usable ? [root] : [],
        searched: 1,
      }
    }
    const origin = ctx.args.str("origin")
    const root = ctx.args.str("root")
    if (!origin && !root) throw new ApiError("pass --origin, --root or --path", "BAD_FLAG")
    return resolveLocalRepo(
      ctx,
      { ...(origin ? { origin: normalizeRemoteUrl(origin) } : {}), ...(root ? { root } : {}) },
      ctx.args.bool("allow-fork") === true,
    )
  },
}

export const REPO_LIST_VERB: VerbSpec = {
  name: "repo-list",
  brief: "List this machine's repos by id, with their checkouts.",
  group: "discover",
  summary:
    "This machine's repos by id (`host/owner/name`, or `root:<sha>` with no origin): each with a readable name, its checkouts and which one is primary. Read from the saved repos and every task's repo. Returns { repos: [{ name, id, primary, checkouts }] }.",
  flags: [],
  handler: async (ctx) => {
    const primaries = primaryCheckouts()
    const byId = new Map<string, string[]>()
    for (const c of await localCheckouts(ctx, false)) {
      const id = repoIdOf(c.identity)
      if (!id) continue
      byId.set(id, [...(byId.get(id) ?? []), c.path])
    }
    const repos = [...byId].map(([id, checkouts]) => ({ id, primary: primaries[id] ?? null, checkouts }))
    const listed = repos.map(({ id, primary, checkouts }) => ({ id, path: primary ?? checkouts[0] ?? "" }))
    const named = repos.map((repo) => ({
      name: repoIdLabel({ id: repo.id, path: repo.primary ?? repo.checkouts[0] ?? "" }, listed),
      ...repo,
    }))
    return { repos: named.sort((a, b) => a.id.localeCompare(b.id)) }
  },
}
