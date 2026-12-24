import { hasHelpFlag, hasHelpOutsideValues } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { withoutStateRepair } from "@sma1lboy/rove-core/state/store.ts"

type Usage = (rest: readonly string[]) => string | Promise<string>

const webUsage: Usage = async () =>
  (await import("rove-bridge/cli-args")).BRIDGE_USAGE.replace("usage: rove-bridge", `usage: ${ROVE_PRODUCT_NAME} web`)

const skillUsage: Usage = async () => (await import("../commands/skill-cmd.ts")).skillUsage()

const COMMAND_USAGE: Readonly<Record<string, Usage>> = {
  add: async (rest) =>
    rest.some((arg) => arg.startsWith("--remote"))
      ? (await import("../machine/add-remote.ts")).USAGE
      : (await import("./project-usage.ts")).ADD_USAGE,
  remove: async () => (await import("./project-usage.ts")).REMOVE_USAGE,
  adopt: async () => (await import("./project-usage.ts")).ADOPT_USAGE,
  completions: async () => (await import("../commands/completions-cmd.ts")).completionUsage(),
  export: async () => (await import("../commands/export-cmd.ts")).EXPORT_USAGE,
  repo: async () => (await import("../commands/repo-cmd.ts")).REPO_USAGE,
  update: async () => (await import("../commands/update.ts")).updateUsage(),
  theme: async () => (await import("../theme.ts")).themeUsage(),
  feedback: async () => (await import("../commands/feedback-cmd.ts")).FEEDBACK_USAGE,
  daemon: async (rest) =>
    rest[0] === "autostart"
      ? (await import("../daemon/daemon-autostart.ts")).AUTOSTART_USAGE
      : (await import("../daemon/daemon-cmd.ts")).daemonUsage(),
  gateway: async () => (await import("../commands/gateway-cmd.ts")).usage(),
  mcp: async () => (await import("../commands/mcp-cmd.ts")).usage(),
  machine: async (rest) => {
    if (rest[0] === "exec") return (await import("../machine/machine-exec.ts")).EXEC_HELP
    if (rest[0] === "sandbox-exec") return (await import("@sma1lboy/rove-core/machines/sandbox.ts")).SANDBOX_EXEC_USAGE
    return (await import("../machine/machine-usage.ts")).MACHINE_USAGE
  },
  weixin: async () => (await import("rove-weixin/cli")).WEIXIN_USAGE,
  lark: async () => (await import("rove-lark/cli")).LARK_USAGE,
  inbox: async () => (await import("../commands/inbox-cmd.ts")).USAGE,
  bot: async () => (await import("../commands/bot-cmd.ts")).USAGE,
  doctor: async () => (await import("../doctor/doctor-cmd.ts")).doctorUsage(),
  config: async () => (await import("../commands/config-cmd.ts")).configUsage(),
  reset: async () => (await import("../commands/reset-cmd.ts")).resetUsage(),
  "pty-host": async () => (await import("../pty-host-cmd.ts")).PTY_HOST_USAGE,
  skill: skillUsage,
  "--skill": skillUsage,
  mod: async () => (await import("../mod/mod-cmd.ts")).modUsage(),
  web: webUsage,
  "--web": webUsage,
  hook: async () => (await import("@sma1lboy/rove-api/cli/hook-cmd.ts")).HOOK_USAGE,
  "remote-workspace": () => internalUsage("remote-workspace"),
}

function internalUsage(command: string): string {
  return `Usage: ${ROVE_PRODUCT_NAME} ${command}\n\nRove starts this command itself; it is not meant to be run by hand.`
}

async function asksForHelp(command: string, rest: readonly string[]): Promise<boolean> {
  if (command === "_tmux-shim") return false
  if (command === "feedback") return hasHelpOutsideValues(rest)
  if (command.startsWith("_")) return hasHelpFlag(rest.slice(0, 1))
  if (command === "machine" && rest[0] === "exec") {
    const args = (await import("../machine/machine-exec.ts")).parseExecArgs(rest.slice(1))
    return typeof args === "object" && "help" in args
  }
  if (command === "machine" && rest[0] === "sandbox-exec") {
    const args = (await import("@sma1lboy/rove-core/machines/sandbox.ts")).parseSandboxExecArgs(rest.slice(1))
    return typeof args === "object" && "help" in args
  }
  if (command === "mod" && rest[0] === "action" && rest[1] === "invoke") return hasHelpFlag(rest.slice(2, 3))
  return hasHelpFlag(rest)
}

export function commandHelp(args: readonly string[]): Promise<string | null> {
  return withoutStateRepair(() => findHelp(args))
}

async function findHelp(args: readonly string[]): Promise<string | null> {
  const [command, ...rest] = args
  if (command === undefined) return null
  if (command === "api") return (await import("@sma1lboy/rove-api/cli/api-help.ts")).apiHelp(rest)
  if (!(await asksForHelp(command, rest))) return null
  if (command.startsWith("_")) return internalUsage(command)
  const usage = Object.hasOwn(COMMAND_USAGE, command) ? COMMAND_USAGE[command] : undefined
  return usage ? await usage(rest) : (await import("../usage.ts")).topLevelUsage()
}
