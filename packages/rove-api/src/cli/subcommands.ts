export const TOP_LEVEL_SUBCOMMANDS = [
  "completions",
  "add",
  "remove",
  "adopt",
  "export",
  "repo",
  "api",
  "daemon",
  "gateway",
  "mcp",
  "machine",
  "weixin",
  "lark",
  "inbox",
  "bot",
  "doctor",
  "config",
  "reset",
  "theme",
  "skill",
  "mod",
  "web",
  "feedback",
  "update",
] as const

export type VerbedSubcommand =
  | "daemon"
  | "gateway"
  | "mcp"
  | "machine"
  | "mod"
  | "repo"
  | "skill"
  | "theme"
  | "weixin"
  | "lark"
  | "inbox"
  | "bot"

export const SUBCOMMAND_VERBS: Readonly<Record<VerbedSubcommand, readonly string[]>> = {
  daemon: ["status", "start", "stop", "restart", "relay", "autostart"],
  gateway: ["status", "enable", "disable", "list", "add", "remove", "set-key", "delete-key", "reset-cooldown"],
  mcp: ["serve", "status", "enable", "disable", "token", "config", "tools"],
  machine: [
    "add",
    "doctor",
    "update",
    "remove",
    "list",
    "tunnel",
    "inbound",
    "primary",
    "mcp",
    "sandbox",
    "sandbox-exec",
    "exec",
    "pair",
    "pairs",
    "revoke",
  ],
  mod: [
    "install",
    "link",
    "list",
    "search",
    "outdated",
    "update",
    "enable",
    "disable",
    "unlink",
    "uninstall",
    "config-dir",
    "log",
    "action",
    "pane",
    "widget",
  ],
  repo: ["show", "set", "unset"],
  skill: ["install", "status", "print"],
  theme: ["list", "add", "import", "use", "remove"],
  weixin: ["login", "logout", "status", "allow", "deny", "send", "bot"],
  inbox: ["token", "rotate", "send"],
  bot: ["create", "install", "list", "show", "open", "set", "pause", "resume", "due"],
  lark: ["connect", "disconnect", "status", "allow", "deny", "tone", "bot"],
}
