import type { GitRunResult } from "./git.ts"

const NO_COMMIT_YET = /^error: '(.+?)\/?' does not have a commit checked out$/m

const JUST_GONE = /(unable to stat|open\().*No such file or directory/
const TRIES = 5
const EXCLUDED_ONE_BY_ONE = 100

type Git = (args: readonly string[], env?: Record<string, string>) => Promise<GitRunResult>

export interface Added {
  readonly out: GitRunResult
  readonly skipped: readonly string[]
}

export async function addAll(git: Git, mode: "-A" | "-u" = "-A", specs: readonly string[] = []): Promise<Added> {
  const skipped: string[] = []
  for (let tries = 1; ; ) {
    const but = excluding(skipped)
    const only = specs.length > 0 ? [...specs, ...but] : but.length > 0 ? [".", ...but] : []
    const out = await git(["add", mode, ...(only.length > 0 ? ["--", ...only] : [])], { LC_ALL: "C" })
    if (out.exitCode !== 0 && JUST_GONE.test(out.stderr) && tries++ < TRIES) continue
    const dir = out.exitCode === 0 ? undefined : NO_COMMIT_YET.exec(out.stderr)?.[1]
    if (!dir || skipped.includes(dir)) return { out, skipped }
    skipped.push(dir)
  }
}

const excluding = (names: readonly string[]): string[] => names.map((name) => `:(top,exclude,literal)${name}`)

export async function addExcept(
  git: Git,
  addListed: (names: readonly string[]) => Promise<GitRunResult>,
  { untracked, large }: { readonly untracked: readonly string[]; readonly large: readonly string[] },
): Promise<Added> {
  if (large.length <= EXCLUDED_ONE_BY_ONE) {
    const isNew = new Set(untracked)
    const tracked = large.filter((name) => !isNew.has(name))
    const known = await addAll(git, "-u", tracked.length > 0 ? [".", ...excluding(tracked)] : [])
    return known.out.exitCode === 0 ? addAll(git, "-A", [".", ...excluding(large)]) : known
  }
  const listed = await git(["ls-files", "-m", "-z"])
  if (listed.exitCode !== 0) return { out: listed, skipped: [] }
  const left = new Set(large)
  const kept = [...listed.stdout.split("\0").filter(Boolean), ...untracked].filter((name) => !left.has(name))
  const files = kept.filter((name) => !name.endsWith("/"))
  const out = files.length > 0 ? await addListed(files) : { stdout: "", stderr: "", exitCode: 0 }
  const repos = kept.filter((name) => name.endsWith("/")).map((name) => `:(top,literal)${name.slice(0, -1)}`)
  return out.exitCode !== 0 || repos.length === 0 ? { out, skipped: [] } : addAll(git, "-A", repos)
}
