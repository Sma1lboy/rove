import path from "node:path"
import { fewAtOnce } from "@sma1lboy/rove-core/exec/few-at-once.ts"
import type { CheckpointRecord } from "@sma1lboy/rove-daemon/daemon/contracts/checkpoint-contracts.ts"
import { fillIndex, headCommit } from "../checkpoint.ts"
import { type RewindGit, must, read, shell } from "./git-read.ts"
import { feedIndex, linesFrom, withTempIndex } from "./temp-index.ts"

const ASIDE = `top=\${TMPDIR:-/tmp}/rove-diff-$(id -u)
mkdir -p -m 700 "$top" && [ -O "$top" ] && [ ! -L "$top" ] || exit 1
find "$top/" -mindepth 1 -maxdepth 1 -mmin +60 -exec rm -rf {} + 2>/dev/null
mktemp -d "$top/XXXXXX"`

export async function workSince<T>(
  { deps, exec, cwd }: RewindGit,
  last: CheckpointRecord,
  show: (tree: string, env: Record<string, string>) => Promise<T>,
): Promise<T | undefined> {
  const g: RewindGit = { deps, exec: fewAtOnce(exec), cwd }
  const objects = path.resolve(g.cwd, (await read(g, ["rev-parse", "--git-path", "objects"])).trim())
  const dir = (await shell(g, "making a folder for the comparison", ASIDE)).trim()
  const env = { GIT_OBJECT_DIRECTORY: dir, GIT_ALTERNATE_OBJECT_DIRECTORIES: JSON.stringify(objects) }
  try {
    const tree = await withTempIndex(g, async (gitIdx, indexPath) => {
      const head = await headCommit(g.deps, g.exec, g.cwd)
      const now = await fillIndex(g.deps, g.exec, g.cwd, head, gitIdx, indexPath, { env })
      if (now.large.length === 0) return now.tree
      await feedIndex(g, indexPath, await linesFrom(g, last.tree, now.large))
      const written = await gitIdx(["write-tree"], env)
      must(written, "write-tree")
      return written.stdout.trim()
    })
    return tree === last.tree ? undefined : await show(tree, env)
  } finally {
    await g.exec.run(["rm", "-rf", dir]).catch(() => undefined)
  }
}
