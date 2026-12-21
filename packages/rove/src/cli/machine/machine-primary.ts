import { resolve } from "node:path"
import { expandTilde } from "@sma1lboy/rove-core/lib/node/path-home.ts"
import { switchFlag } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { repoIdentity } from "@sma1lboy/rove-core/machines/repo-identity.ts"
import { primaryCheckouts, repoIdOf, setPrimaryCheckout } from "@sma1lboy/rove-core/machines/repo-ref.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"

export function machinePrimary(
  argv: readonly string[],
  usageError: (message: string) => never,
  fail: (message: string) => never = usageError,
): void {
  const clear = switchFlag(argv, "--clear")
  if (clear === undefined) usageError("--clear takes true or false")
  const rest = argv.filter((a) => a !== "--clear" && !a.startsWith("--clear="))
  const badFlag = rest.find((a) => a.startsWith("-"))
  if (badFlag) usageError(`primary: unknown flag "${badFlag}"`)
  if (rest.length > 1) usageError(`primary: unexpected argument "${rest[1]}"`)
  const target = rest[0]
  if (!target) {
    const marks = Object.entries(primaryCheckouts())
    if (marks.length === 0) process.stdout.write("No primary checkouts marked.\n")
    for (const [id, path] of marks) process.stdout.write(`${id}  ${path}\n`)
    return
  }
  const path = resolve(expandTilde(target))
  const id = repoIdOf(repoIdentity(path))
  if (!id) fail(`primary: ${path} is not a git checkout`)
  setPrimaryCheckout(id, clear ? null : path)
  process.stdout.write(
    clear
      ? `${ROVE_PRODUCT_NAME} machine: ${id} has no primary checkout now\n`
      : `${ROVE_PRODUCT_NAME} machine: ${id} resolves to ${path} here\n`,
  )
}
