import path from "node:path"
import {
  type BinaryFinderSpec,
  BinaryNotFoundError,
  createBinaryFinder,
  npmStyleDirs,
} from "../../routing/binary-discovery.ts"

class PiFamilyBinaryNotFoundError extends BinaryNotFoundError {
  constructor(name: string, checkedPaths: readonly string[]) {
    super(
      `${name} CLI binary`,
      `Ensure '${name}' is on PATH (e.g. \`brew install ${name}\`, or \`npm i -g ${name === "omp" ? "@oh-my-pi/pi-coding-agent" : "@earendil-works/pi-coding-agent"}\`).`,
      checkedPaths,
    )
    this.name = "PiFamilyBinaryNotFoundError"
  }
}

function candidatesFor(name: string, ctx: Parameters<BinaryFinderSpec["candidates"]>[0]): readonly string[] {
  const { home } = ctx
  const out = npmStyleDirs(ctx, ["system", "local", "bun", "bin"]).map((dir) => path.join(dir, name))
  const packageName = name === "omp" ? "@oh-my-pi/pi-coding-agent" : "@earendil-works/pi-coding-agent"
  for (const prefix of [path.join(home, ".npm-global"), "/usr/local", "/opt/homebrew"]) {
    out.push(path.join(prefix, "bin", name))
    out.push(path.join(prefix, "lib/node_modules", packageName, "dist", "cli.js"))
  }
  return out
}

export const findPiBinary = createBinaryFinder({
  name: "pi",
  candidates: (ctx) => candidatesFor("pi", ctx),
  notFound: (checked) => new PiFamilyBinaryNotFoundError("pi", checked),
})

export const findOmpBinary = createBinaryFinder({
  name: "omp",
  candidates: (ctx) => candidatesFor("omp", ctx),
  notFound: (checked) => new PiFamilyBinaryNotFoundError("omp", checked),
})
