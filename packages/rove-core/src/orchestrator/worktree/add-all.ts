import type { GitRunResult } from "./git.ts"

const NO_COMMIT_YET = /^error: '(.+?)\/?' does not have a commit checked out$/m

const JUST_GONE = /(unable to stat|open\().*No such file or directory/
const TRIES = 5

export async function addAll(
  git: (args: readonly string[], env?: Record<string, string>) => Promise<GitRunResult>,
): Promise<{ readonly out: GitRunResult; readonly skipped: readonly string[] }> {
  const skipped: string[] = []
  for (let tries = 1; ; ) {
    const only = skipped.length > 0 ? ["--", ".", ...skipped.map((dir) => `:(top,exclude,literal)${dir}`)] : []
    const out = await git(["add", "-A", ...only], { LC_ALL: "C" })
    if (out.exitCode !== 0 && JUST_GONE.test(out.stderr) && tries++ < TRIES) continue
    const dir = out.exitCode === 0 ? undefined : NO_COMMIT_YET.exec(out.stderr)?.[1]
    if (!dir || skipped.includes(dir)) return { out, skipped }
    skipped.push(dir)
  }
}
