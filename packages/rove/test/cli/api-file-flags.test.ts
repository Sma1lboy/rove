import { VERBS } from "@sma1lboy/rove-api/cli/api/verbs/verbs.ts"
import { expect, it } from "vitest"

const NOT_READ: Readonly<Record<string, string>> = {
  "* --repo": "names a directory; no file text comes back",
  "add --profile": "names a saved profile",
  "adopt --worktree": "names a directory; no file text comes back",
  "batch --file": "only the CLI may pass it, and it reads its own file",
  "panel-show --path": "shown on the owner's own screen, relative to the worktree",
  "repo-match --path": "names a directory; no file text comes back",
  "session-move --target-repo": "names a directory; no file text comes back",
  "tab-new --file": "already held inside the worktree for every caller, links resolved",
  "update --project": "names a directory; no file text comes back",
  "web --out": "written, not read",
}

it("marks every path flag whose file is read, or says why it needs no mark", () => {
  const unmarked = VERBS.flatMap((verb) =>
    verb.flags
      .filter((flag) => /PATH|FILE|DIR/.test(flag.placeholder ?? "") || /(^|-)(file|path)$/.test(flag.name))
      .filter((flag) => !flag.file && !NOT_READ[`* --${flag.name}`] && !NOT_READ[`${verb.name} --${flag.name}`])
      .map((flag) => `${verb.name} --${flag.name}`),
  )
  expect(unmarked).toEqual([])
})
