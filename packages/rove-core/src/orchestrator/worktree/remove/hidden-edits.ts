import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"

const SCRIPT = `git ls-files -v | LC_ALL=C grep -q '^[a-zS] ' || exit 0
t=$(git rev-parse --git-path rove-hidden-index-$$) && trap 'rm -f "$t" "$t-names"' EXIT &&
cp "$(git rev-parse --git-path index)" "$t" && export GIT_INDEX_FILE="$t" && git ls-files -z > "$t-names" &&
git update-index -z --no-assume-unchanged --stdin < "$t-names" &&
git update-index -z --no-skip-worktree --stdin < "$t-names" &&
git diff-files --name-only --diff-filter=d --ignore-submodules -z`

export async function hiddenEdits(exec: ExecHost, worktreePath: string): Promise<string[]> {
  const out = await exec.run(["sh", "-c", SCRIPT], { cwd: worktreePath })
  if (out.exitCode !== 0) throw new Error(`git ls-files -v failed: ${out.stderr.trim()}`)
  return out.stdout.split("\0").filter(Boolean)
}
