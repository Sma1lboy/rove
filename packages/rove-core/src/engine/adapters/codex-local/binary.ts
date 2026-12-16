import path from "node:path"
import { BinaryNotFoundError, createBinaryFinder, npmStyleDirs } from "../../routing/binary-discovery.ts"

export type { BinaryDiscoveryDeps } from "../../routing/binary-discovery.ts"

export class CodexBinaryNotFoundError extends BinaryNotFoundError {
  constructor(checkedPaths: readonly string[]) {
    super(
      "Codex CLI binary",
      "Ensure 'codex' is on PATH (e.g. `brew install codex` or the official installer).",
      checkedPaths,
    )
    this.name = "CodexBinaryNotFoundError"
  }
}

export const findCodexBinary = createBinaryFinder({
  name: "codex",
  candidates({ deps, home }) {
    return npmStyleDirs({ deps, home }, ["system", "nvm", "local", "bun", "bin"]).map((dir) => path.join(dir, "codex"))
  },
  notFound: (checked) => new CodexBinaryNotFoundError(checked),
})
