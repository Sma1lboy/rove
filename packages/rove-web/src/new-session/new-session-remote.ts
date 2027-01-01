import { setPins } from "../engine-pick/engine-set.ts"
import { isAbsolutePath, splitRepoRow } from "./new-task-paths.ts"

export interface RemoteRepo {
  readonly id: string
  readonly primary: string | null
  readonly checkouts: readonly string[]
}

export interface RemotePick {
  readonly ref: string
  readonly clone: boolean
}

export function cloneLabel(ref: string): string {
  return ref
    .replace(/\.git$/, "")
    .split(/[/:]/)
    .filter(Boolean)
    .slice(-2)
    .join("/")
}

export function remoteRef(repo: RemoteRepo): string {
  if (!repo.id.startsWith("root:")) return repo.id
  return repo.primary ?? repo.checkouts[0] ?? repo.id
}

export function remoteCheckout(pick: RemotePick | null, repos: readonly RemoteRepo[]): string | null {
  if (!pick || pick.clone) return null
  if (isAbsolutePath(pick.ref)) return pick.ref
  const repo = repos.find((r) => r.id === pick.ref)
  return repo?.primary ?? repo?.checkouts[0] ?? null
}

export function seedRemotePick(seed: string | undefined, repos: readonly RemoteRepo[]): RemotePick | null {
  if (!seed) {
    const only = repos.length === 1 ? repos[0] : undefined
    return only ? { ref: remoteRef(only), clone: false } : null
  }
  const hit = repos.find((repo) => repo.id === seed || repo.checkouts.includes(seed))
  if (hit) return { ref: remoteRef(hit), clone: false }
  return isAbsolutePath(seed) ? { ref: seed, clone: false } : null
}

export function githubRepoHeld(held: readonly string[], nameWithOwner: string, remote: boolean): boolean {
  const name = nameWithOwner.toLowerCase()
  if (remote) return held.some((id) => id.toLowerCase() === `github.com/${name}`)
  return held.some((path) => splitRepoRow(path).base.toLowerCase() === (name.split("/")[1] ?? ""))
}

export function carriedPick(ref: string, from: readonly RemoteRepo[], to: readonly RemoteRepo[]): RemotePick | null {
  const id = from.find((repo) => repo.id === ref || repo.checkouts.includes(ref))?.id ?? ref
  const hit = to.find((repo) => repo.id === id)
  if (hit) return { ref: remoteRef(hit), clone: false }
  return id.startsWith("root:") || isAbsolutePath(id) ? null : { ref: id, clone: true }
}

export interface RemoteEngine {
  readonly id: string
  readonly name?: string
  readonly installed?: boolean
}

export function enginesThere<E extends { readonly id: string; readonly name: string }>(
  here: readonly E[],
  there: readonly RemoteEngine[],
): {
  readonly rows: ReadonlyArray<E | { readonly id: string; readonly name: string }>
  readonly missing: ReadonlySet<string>
} {
  const usable = new Set(there.filter((e) => e.installed !== false).map((e) => e.id))
  const missing = new Set(there.length > 0 ? here.filter((e) => !usable.has(e.id)).map((e) => e.id) : [])
  const known = new Set(here.map((e) => e.id))
  const extra = there
    .filter((e) => usable.has(e.id) && !known.has(e.id))
    .map((e) => ({ id: e.id, name: e.name ?? e.id }))
  return { rows: [...here, ...extra], missing }
}

export interface RemoteStartInput {
  readonly pick: RemotePick
  readonly machine: string
  readonly engine: string
  readonly prompt: string
  readonly baseRef: string
  readonly checkout?: string
  readonly engineThere: boolean
  readonly model?: string
  readonly effort?: string
  readonly sentBefore?: boolean
  readonly ids?: string
}

export function remoteSpawnArgs(input: RemoteStartInput): Record<string, unknown> {
  return {
    repo: input.checkout ?? input.pick.ref,
    machine: input.machine,
    ...(input.checkout ? { noWorktree: true } : {}),
    ...(input.pick.clone ? { clone: true } : {}),
    ...(input.baseRef && !input.checkout ? { baseBranch: input.baseRef } : {}),
    ...(input.prompt ? { prompt: input.prompt } : {}),
    ...(input.engine ? { engine: input.engine } : {}),
    ...(input.engineThere ? { engineThere: true } : {}),
    ...(input.engineThere && input.sentBefore ? { sentBefore: true } : {}),
    ...(input.ids ? { ids: input.ids } : {}),
    ...setPins(input),
    ...(input.pick.clone && !input.engineThere && input.prompt ? { background: true } : {}),
  }
}
