import { BinaryNotFoundError, createBinaryFinder, npmStyleBinaryCandidates } from "../../routing/binary-discovery.ts"

export class BobBinaryNotFoundError extends BinaryNotFoundError {
  constructor(checkedPaths: readonly string[]) {
    super(
      "IBM Bob Shell binary",
      "Ensure 'bob' is on PATH (for example `curl -fsSL https://bob.ibm.com/download/bobshell.sh | bash`).",
      checkedPaths,
    )
    this.name = "BobBinaryNotFoundError"
  }
}

export const findBobBinary = createBinaryFinder({
  name: "bob",
  candidates: (ctx) => npmStyleBinaryCandidates(ctx, "bob"),
  notFound: (checked) => new BobBinaryNotFoundError(checked),
})
