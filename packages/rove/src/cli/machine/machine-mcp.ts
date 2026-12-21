import { switchFlag } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { getMachine, isRelayMachine, updateMachine } from "@sma1lboy/rove-core/machines/registry.ts"
import { forwardedMcp } from "@sma1lboy/rove-core/machines/remote-mcp.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"

export function machineMcp(
  argv: readonly string[],
  usageError: (message: string) => never,
  fail: (message: string) => never = usageError,
): void {
  const clear = switchFlag(argv, "--clear")
  if (clear === undefined) usageError("mcp: --clear takes true or false")
  const restArgs = argv.filter((a) => a !== "--clear" && !a.startsWith("--clear="))
  const badFlag = restArgs.find((a) => a.startsWith("-"))
  if (badFlag) usageError(`mcp: unknown flag "${badFlag}"`)
  if (restArgs.length > 3) usageError(`mcp: unexpected argument "${restArgs[3]}"`)
  const [alias, name, url] = restArgs
  if (!alias) usageError("mcp: name the machine: mcp <alias> [<name> <url> | <name> --clear]")
  const config = getMachine(alias)
  if (!config) fail(`no machine named "${alias}" (see \`${ROVE_PRODUCT_NAME} machine list\`)`)
  if (isRelayMachine(config)) {
    fail(
      `${alias} is paired through the Rove relay, which carries Rove's own requests and commands only: it forwards no ports, so no MCP server there can be forwarded here`,
    )
  }
  const servers = config.mcp ?? []
  if (!name) {
    if (servers.length === 0) process.stdout.write(`No MCP servers forwarded from ${alias}.\n`)
    for (const [i, fwd] of forwardedMcp(alias, servers).entries()) {
      process.stdout.write(`${fwd.server}  ${servers[i]?.url} → ${fwd.url}\n`)
    }
    return
  }
  if (!/^[A-Za-z0-9_-]+$/.test(name)) usageError(`mcp: "${name}" is not a server name (letters, digits, _ and -)`)
  const rest = servers.filter((s) => s.name !== name)
  if (clear) {
    updateMachine(alias, { mcp: rest })
    process.stdout.write(`${ROVE_PRODUCT_NAME} machine: ${alias} no longer forwards ${name}\n`)
    return
  }
  if (!url || forwardedMcp(alias, [{ name, url }]).length === 0) {
    usageError(`mcp: give the server's http(s) URL as ${alias} reaches it, e.g. http://127.0.0.1:12306/mcp`)
  }
  updateMachine(alias, { mcp: [...rest, { name, url }] })
  const [fwd] = forwardedMcp(alias, [{ name, url }])
  process.stdout.write(
    `${ROVE_PRODUCT_NAME} machine: new sessions with a workspace on ${alias} get ${fwd?.server} (${url} there, ${fwd?.url} here)\n`,
  )
}
