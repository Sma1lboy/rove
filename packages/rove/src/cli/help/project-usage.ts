import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"

const CLI_NAME = ROVE_PRODUCT_NAME

export const ADD_USAGE = [
  `Usage: ${CLI_NAME} add [path]`,
  `       ${CLI_NAME} add --remote --host <host> --user <user> --path <basePath> [--port N] [--key [path] | --password]`,
  "",
  "Save a repo for the new-task picker. With --remote, register an SSH-backed",
  "project whose worktrees live on <host>; engine launch over SSH is pending.",
  "",
].join("\n")

export const REMOVE_USAGE = [
  `Usage: ${CLI_NAME} remove [path] [--purge-credentials]`,
  "",
  "Forget a saved project (drop it from the new-task picker). Non-destructive:",
  "the repo's files, worktrees, branches and tasks all stay on disk. A remote",
  "(ssh://) project also has its stored connection config dropped.",
  "",
  "  path defaults to the current directory. Pass an exact saved entry (e.g. a",
  "  remote `ssh://user@host` key) to remove it verbatim. Run with no match to",
  "  print the current saved projects.",
  "",
  "  --purge-credentials  also delete the remote project's SSH password from",
  "                       the OS keychain. Off by default: forgetting a project",
  "                       should not silently destroy a stored secret.",
  "",
].join("\n")

export const ADOPT_USAGE = [
  `Usage: ${CLI_NAME} adopt [glob] [--repo <path>] [--vendor <v>] [--yes]`,
  "",
  `Import existing git worktrees in a repo as ${CLI_NAME} tasks.`,
  "No glob → dry-run listing. With a glob → list matches; --yes adopts them.",
  "",
  "Options:",
  "  --repo <path>   Repo to scan (default: current directory)",
  "  --vendor <v>    Engine vendor for adopted tasks",
  "  -y, --yes       Actually adopt the matched worktrees",
  "  -h, --help      Print this help",
  "",
].join("\n")
