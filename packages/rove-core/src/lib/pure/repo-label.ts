export interface LabelledRepo {
  readonly repo: string
  readonly hostLabel?: string
}

export interface LabelledProject {
  readonly repo: string
  readonly repoId?: string | undefined
}

const WINDOWS = /^[a-z]:|^[/\\]{2}[^/\\]+[/\\][^/\\]+/i

const pathParts = (path: string): string[] => path.split(WINDOWS.test(path) ? /[\\/]/ : "/").filter(Boolean)

const pathTail = (path: string, depth: number): string => pathParts(path).slice(-depth).join("/")

export const repoFolder = (repo: string): string => pathTail(repo, 1) || repo

function distinctTail(repo: string, others: readonly string[]): string {
  const deepest = pathParts(repo).length
  let depth = 2
  while (depth < deepest && others.some((other) => pathTail(other, depth) === pathTail(repo, depth))) depth++
  return pathTail(repo, depth)
}

export function projectLabel(repo: string, repos: readonly (string | LabelledRepo)[], hostLabel?: string): string {
  const base = repoFolder(repo)
  const host = hostLabel ?? ""
  const same = repos
    .map((entry) =>
      typeof entry === "string" ? { repo: entry, host: "" } : { repo: entry.repo, host: entry.hostLabel ?? "" },
    )
    .filter((entry) => (entry.repo !== repo || entry.host !== host) && repoFolder(entry.repo) === base)
  if (same.length === 0) return base
  const here = same.filter((entry) => entry.host === host).map((entry) => entry.repo)
  if (here.length === 0) return host ? `${host}:${base}` : base
  const tail = distinctTail(repo, here)
  const depth = pathParts(tail).length
  const repeats = same.some((entry) => entry.host !== host && pathTail(entry.repo, depth) === tail)
  return repeats && host ? `${host}:${tail}` : tail
}

const ROOT_ID = "root:"

const ownerAndName = (id: string | undefined): string | null =>
  !id || id.startsWith(ROOT_ID) ? null : id.split("/").slice(-2).join("/")

export function mergedProjectLabel(project: LabelledProject, all: readonly LabelledProject[]): string {
  const base = repoFolder(project.repo)
  const others = all.filter((other) => other !== project && repoFolder(other.repo) === base)
  if (others.length === 0) return base
  const id = project.repoId
  const name = ownerAndName(id)
  if (id && name) return others.some((other) => other.repoId !== id && ownerAndName(other.repoId) === name) ? id : name
  return projectLabel(
    project.repo,
    others.map((other) => other.repo),
  )
}

export interface ListedRepo {
  readonly id: string
  readonly path: string
}

export function repoIdLabel(repo: ListedRepo, all: readonly ListedRepo[]): string {
  if (!repo.id.startsWith(ROOT_ID)) return repo.id
  return projectLabel(
    repo.path,
    all.filter((other) => other.id !== repo.id && other.id.startsWith(ROOT_ID)).map((other) => other.path),
  )
}
