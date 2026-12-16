import { BinaryNotFoundError, createBinaryFinder, npmStyleBinaryCandidates } from "../../routing/binary-discovery.ts"

export type { BinaryDiscoveryDeps } from "../../routing/binary-discovery.ts"

export class CopilotBinaryNotFoundError extends BinaryNotFoundError {
  constructor(checkedPaths: readonly string[]) {
    super(
      "GitHub Copilot CLI binary",
      "Ensure 'copilot' is on PATH (for example `npm install -g @github/copilot` or `brew install copilot-cli`).",
      checkedPaths,
    )
    this.name = "CopilotBinaryNotFoundError"
  }
}

export const findCopilotBinary = createBinaryFinder({
  name: "copilot",
  candidates: (ctx) => npmStyleBinaryCandidates(ctx, "copilot"),
  notFound: (checked) => new CopilotBinaryNotFoundError(checked),
})
