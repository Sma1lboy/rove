export const pathParts = (path: string): string[] => path.split(/[\\/]/).filter(Boolean)

export const repoLabel = (repo: string): string => pathParts(repo).pop() ?? repo

interface Labelled {
  readonly repo: string
  readonly repoId?: string | undefined
}

export interface LabelledRepo {
  readonly repo: string
  readonly host: string
}

export function projectLabel(repo: string, repos: readonly LabelledRepo[], host = ""): string {
  const base = repoLabel(repo)
  const collisions = repos.filter(
    (entry) => (entry.repo !== repo || entry.host !== host) && repoLabel(entry.repo) === base,
  )
  if (collisions.length === 0) return base
  const tailOf = (path: string) => pathParts(path).slice(-2).join("/")
  if (collisions.some((entry) => entry.host === host)) {
    const tailRepeats = collisions.some((entry) => entry.host !== host && tailOf(entry.repo) === tailOf(repo))
    return tailRepeats && host ? `${host}:${tailOf(repo)}` : tailOf(repo)
  }
  return host ? `${host}:${base}` : base
}

const repoIdTail = (id: string): string | null => (id.startsWith("root:") ? null : id.split("/").slice(-2).join("/"))

export function mergedLabel(project: Labelled, all: readonly Labelled[]): string {
  const base = repoLabel(project.repo)
  const others = all.filter((other) => other !== project && repoLabel(other.repo) === base)
  if (others.length === 0) return base
  const id = project.repoId
  const tail = id ? repoIdTail(id) : null
  if (id && tail) {
    return others.some((other) => other.repoId && other.repoId !== id && repoIdTail(other.repoId) === tail) ? id : tail
  }
  return projectLabel(
    project.repo,
    [project, ...others].map((entry) => ({ repo: entry.repo, host: "" })),
  )
}
