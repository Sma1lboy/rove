import { SUBCOMMAND_VERBS } from "@sma1lboy/rove-api/cli/subcommands.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { EXEC_USAGE } from "./machine-exec.ts"
import { SANDBOX_USAGE } from "./machine-sandbox.ts"

const CLI_NAME = ROVE_PRODUCT_NAME

const RELAY_USAGE = [
  "  pair [--server <url>]   Let another computer control this one through the Rove relay (prints a one-time code)",
  "  pairs                   List the computers paired with this one through the relay",
  "  revoke <id|name>        Cut a relay pairing off at once (from `pairs`)",
]

const RELAY_ADD_USAGE = [
  "  --code <XXXX-XXXX>      Pair through the Rove relay with the code `machine pair` printed there (no SSH)",
  "  --server <url>          Relay to use with --code or pair (default: the one `rove --web` uses, else the hosted one)",
]

export const MACHINE_USAGE = [
  `Usage: ${CLI_NAME} machine <${SUBCOMMAND_VERBS.machine.join("|")}> [options]`,
  "",
  "Manage the other computers running Rove. Each one is reached over SSH, or through",
  "the Rove relay after `machine pair` (no SSH); its tasks appear in the sidebar.",
  "",
  "Commands:",
  "  add <ssh-target>        Register a machine (verifies it, offering fixes, before saving)",
  "  add --code <code>       Register a machine that ran `machine pair` (through the relay, no SSH)",
  ...RELAY_USAGE,
  ...EXEC_USAGE,
  "  doctor [alias]          Re-check registered machines and offer the same fixes",
  "  update [alias]          Update Rove on a machine (all of them without an alias) and restart its daemon",
  "  remove <alias>          Forget a machine (nothing on it is touched; a sandbox is closed)",
  "  list                    Show registered machines",
  "  tunnel <alias>          Keep a reverse tunnel to <alias> so it can reach THIS machine",
  "  inbound [allow|deny <class>]  What other machines' hubs may run here (default: everything)",
  "  primary [<path>] [--clear]    The checkout a repo id resolves to here when there are several",
  "  mcp <alias> [<name> <url>|<name> --clear]  MCP servers on <alias> to forward into sessions whose workspace is there",
  ...SANDBOX_USAGE,
  "  sandbox-exec [-t] [--provider e2b|daytona] <id> <command>  Run a command in a cloud sandbox (a sandbox machine's `ssh`)",
  "",
  "Add options:",
  "  --alias <name>          Local name for the machine (default: the target you typed)",
  "  --port <n>              SSH port (default: whatever ssh_config says)",
  "  --identity <file>       SSH private key (default: ssh-agent / ssh_config)",
  "  --yes                   Run every offered fix without asking (add, doctor)",
  ...RELAY_ADD_USAGE,
  "",
  "Tunnel options (when <alias> cannot reach this machine, e.g. WSL behind Windows NAT):",
  "  --install               Run it as a login service (systemd user unit / launchd agent)",
  "  --uninstall             Stop and remove that service",
  "  --print                 Print the ssh command and service file; change nothing (default)",
  "  --remote-port <n>       Port on <alias>'s loopback that leads back here (default 2222)",
  "  --local-port <n>        This machine's sshd port (default 22)",
  "  Then on <alias>: machine add <you>@127.0.0.1:<remote-port>",
  "",
  "  <ssh-target> is [user@]host[:port] — usually just an ssh_config Host alias.",
  "  In a terminal, a key the machine rejects or a missing Rove is offered as",
  "  a fix (a dedicated hub key, the install script) instead of an error.",
  "",
].join("\n")
