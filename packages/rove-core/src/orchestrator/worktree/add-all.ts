import type { GitRunResult } from "./git.ts"

const NO_COMMIT_YET = /^error: '(.+?)\/?' does not have a commit checked out$/m

export async function addAll(
  git: (args: readonly string[], env?: Record<string, string>) => Promise<GitRunResult>,
): Promise<{ readonly out: GitRunResult; readonly skipped: readonly string[] }> {
  const skipped: string[] = []
  for (;;) {
    const only = skipped.length > 0 ? ["--", ".", ...skipped.map((dir) => `:(top,exclude,literal)${dir}`)] : []
    const out = await git(["add", "-A", ...only], { LC_ALL: "C" })
    const dir = out.exitCode === 0 ? undefined : NO_COMMIT_YET.exec(out.stderr)?.[1]
    if (!dir || skipped.includes(dir)) return { out, skipped }
    skipped.push(dir)
  }
}
