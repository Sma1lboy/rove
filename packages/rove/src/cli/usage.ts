import { SUBCOMMAND_VERBS, type VerbedSubcommand } from "@sma1lboy/rove-api/cli/subcommands.ts"
import type { ProductCliName } from "@sma1lboy/rove-core/product.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"

const MAX_LISTED_VERBS = 7

function verbs(command: VerbedSubcommand): string {
  const all = SUBCOMMAND_VERBS[command]
  return all.length <= MAX_LISTED_VERBS ? `(${all.join("|")})` : `(${all.slice(0, 4).join("|")}|…)`
}

export function topLevelUsage(cliName: ProductCliName = ROVE_PRODUCT_NAME): string {
  return [
    `${cliName} ${CURRENT_VERSION}`,
    "",
    `Usage: ${cliName} [command] [options]`,
    "",
    "Run with no command to launch PureTUI.",
    `Run \`${cliName} .\` (or \`${cliName} <path>\`) to open a directory as a standalone task.`,
    "",
    "Commands:",
    "  completions <shell>     Generate shell completion script (bash/zsh/fish)",
    "  add [path]              Save a repo path for the new-task picker",
    "  remove [path]           Forget a saved project (inverse of add; non-destructive)",
    "  adopt [glob]            Import existing git worktrees as tasks",
    "  export [--csv|--json]   Print the task list (json/csv/table; daemon-free)",
    `  repo <verb>             Per-repo init script + first prompt ${verbs("repo")}`,
    `  api <verb>              Scriptable RPC surface for agents (see \`${cliName} api --help\`)`,
    `  daemon <verb>           Manage the daemon ${verbs("daemon")}`,
    `  gateway <verb>          Optional local loopback provider gateway ${verbs("gateway")}`,
    `  mcp <verb>              Opt-in MCP server for external clients ${verbs("mcp")}`,
    `  machine <verb>          Other computers running Rove ${verbs("machine")}`,
    `  weixin <verb>           Talk to Rove from WeChat ${verbs("weixin")}`,
    `  lark <verb>             Talk to Rove from Lark ${verbs("lark")}`,
    `  inbox <verb>            Webhooks: events from assistants and other apps ${verbs("inbox")}`,
    `  bot <verb>              Standing personal agents ${verbs("bot")}`,
    "  doctor [--report|--fix] Diagnose daemon/PTY/engines/git; --fix walks the remedies",
    `  config [--path]         Open ${cliName}'s config file (state.json) in your editor`,
    "  reset [--hard]          Stop runtimes; optionally wipe task/UI state",
    `  theme <verb>            Manage user themes ${verbs("theme")}`,
    `  skill <verb>            Install the ${cliName} agent skill ${verbs("skill")}`,
    `  mod <verb>              Install and run mods ${verbs("mod")}`,
    "  web [bridge flags]      Serve the browser client on 127.0.0.1 and print its link",
    "  feedback                File a GitHub issue on the Rove repo",
    `  update [version|channel|list]   Self-update ${cliName}, switch channel, or list versions`,
    "",
    "Options:",
    "  -v, --version           Print version",
    "  -h, --help              Print this help",
    "  --skill                 Print the agent skill file and exit",
    "  --web [bridge flags]    Alias for `web`",
  ].join("\n")
}
