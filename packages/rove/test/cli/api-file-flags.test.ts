import { VERBS } from "@sma1lboy/rove-api/cli/api/verbs/verbs.ts"
import { classifyMcpVerb } from "@sma1lboy/rove-api/cli/mcp/policy.ts"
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

const GIT_REF = "a ref: git rev-parse --verify has to accept it first, and it refuses a leading -"
const PATTERN = "text to look for, handed to rg or git grep after -e"
const COMPARED = "only compared with what Rove already has"
const GH = "the word after its own gh flag, which takes it as the value whatever it starts with"

const TYPED_TEXT: Readonly<Record<string, string>> = {
  "* --repo": "picks sessions, issues or notes by their project",
  "* --task-id": COMPARED,
  "* --task-ids": COMPARED,
  "* --group": COMPARED,
  "* --status": COMPARED,
  "* --tab": COMPARED,
  "list --activity": COMPARED,
  "list --fields": COMPARED,
  "schema --verb": COMPARED,
  "read-output --session": COMPARED,
  "read-output --cursor": COMPARED,
  "rewind-preview --message": COMPARED,
  "rewind-preview --undo": COMPARED,
  "search --query": PATTERN,
  "worktree-search --query": PATTERN,
  "group-search --query": COMPARED,
  "group-history --thread": COMPARED,
  "memory --topic": COMPARED,
  "watch --until": COMPARED,
  "worktree-text --known": COMPARED,
  "worktree-diff-file --base": GIT_REF,
  "integrate --base": GIT_REF,
  "repo-match --origin": COMPARED,
  "repo-match --root": COMPARED,
  "repo-match --path": "a folder to look up; no file text comes back",
  "outcomes --writer": COMPARED,
  "outcomes --verifier": COMPARED,
  "issue-list --search": COMPARED,
  "routine-runs --id": COMPARED,
  "workitem-list --search": GH,
  "workitem-list --assignee": GH,
  "workitem-list --author": GH,
  "workitem-list --label": GH,
}

it("a verb that counts as reading says what becomes of every text a caller gives it", () => {
  const reads = VERBS.filter(
    (verb) => classifyMcpVerb(verb) === "readonly" || verb.group === "read" || verb.group === "discover",
  )
  const free = reads.flatMap((verb) =>
    verb.flags
      .filter((flag) => !["bool", "int", "uint", "enum"].includes(flag.type) && !flag.file && !flag.runs)
      .map((flag) => ({ flag: flag.name, own: `${verb.name} --${flag.name}` })),
  )
  expect(free.filter(({ flag, own }) => !TYPED_TEXT[own] && !TYPED_TEXT[`* --${flag}`]).map(({ own }) => own)).toEqual(
    [],
  )
  const used = new Set(free.flatMap(({ flag, own }) => [own, `* --${flag}`]))
  expect(Object.keys(TYPED_TEXT).filter((name) => !used.has(name))).toEqual([])
})
