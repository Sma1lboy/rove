import path from "node:path"
import { BinaryNotFoundError, createBinaryFinder, npmStyleDirs } from "../../routing/binary-discovery.ts"

export type { BinaryDiscoveryDeps } from "../../routing/binary-discovery.ts"

class KimiBinaryNotFoundError extends BinaryNotFoundError {
  constructor(checkedPaths: readonly string[]) {
    super("Kimi Code CLI binary", "Ensure 'kimi' is on PATH or installed at ~/.kimi-code/bin/kimi.", checkedPaths)
    this.name = "KimiBinaryNotFoundError"
  }
}

export const findKimiBinary = createBinaryFinder({
  name: "kimi",
  candidates: (ctx) =>
    [path.join(ctx.home, ".kimi-code/bin"), ...npmStyleDirs(ctx, ["local", "bin", "homebrew"])].map((dir) =>
      path.join(dir, "kimi"),
    ),
  notFound: (checked) => new KimiBinaryNotFoundError(checked),
})
