import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { gitShell } from "./loose-commits.ts"

const SCRIPT = `git ls-files -v | LC_ALL=C grep -q '^[a-zS] '
case $? in 0) ;; 1) exit 0 ;; *) exit 1 ;; esac
t=$(git rev-parse --git-path rove-hidden-index-$$) && trap 'rm -f "$t" "$t-names"' EXIT &&
cp "$(git rev-parse --git-path index)" "$t" && export GIT_INDEX_FILE="$t" && git ls-files -z > "$t-names" &&
git update-index -z --no-assume-unchanged --stdin < "$t-names" &&
git update-index -z --no-skip-worktree --stdin < "$t-names" &&
git diff-files --name-only --diff-filter=d --ignore-submodules -z`

export async function hiddenEdits(exec: ExecHost, worktreePath: string): Promise<string[]> {
  const out = await exec.run(gitShell(SCRIPT), { cwd: worktreePath })
  if (out.exitCode !== 0) throw new Error(`git ls-files -v failed: ${out.stderr.trim()}`)
  return out.stdout.split("\0").filter(Boolean)
}
