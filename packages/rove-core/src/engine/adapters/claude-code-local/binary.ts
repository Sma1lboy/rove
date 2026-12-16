import path from "node:path"
import { BinaryNotFoundError, createBinaryFinder, npmStyleDirs } from "../../routing/binary-discovery.ts"

export type { BinaryDiscoveryDeps } from "../../routing/binary-discovery.ts"

export class ClaudeBinaryNotFoundError extends BinaryNotFoundError {
  constructor(checkedPaths: readonly string[]) {
    super("Claude Code binary", "Ensure 'claude' is on PATH, or install at ~/.claude/local/claude.", checkedPaths)
    this.name = "ClaudeBinaryNotFoundError"
  }
}

export const findClaudeBinary = createBinaryFinder({
  name: "claude",
  candidates({ deps, home }) {
    const out = [path.join(home, ".claude", "local", "claude")]

    out.push(...npmStyleDirs({ deps, home }, ["nvm"]).map((dir) => path.join(dir, "claude")))

    const nvmRoot = path.join(home, ".nvm", "versions", "node")
    const versions = (deps.readdir?.(nvmRoot) ?? []).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
    for (const v of versions) out.push(path.join(nvmRoot, v, "bin", "claude"))

    out.push(
      ...npmStyleDirs({ deps, home }, ["system", "local", "npmGlobal", "yarn", "bun", "bin"]).map((dir) =>
        path.join(dir, "claude"),
      ),
    )
    return out
  },
  notFound: (checked) => new ClaudeBinaryNotFoundError(checked),
})
