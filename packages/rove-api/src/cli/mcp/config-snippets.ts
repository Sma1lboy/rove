import type { McpMode } from "@sma1lboy/rove-daemon/mcp/types"

export type McpClientKind = "claude-desktop" | "cursor" | "codex" | "claude-code" | "generic"
export type McpTransportKind = "stdio" | "http"

export const MCP_CLIENT_KINDS: readonly McpClientKind[] = [
  "claude-desktop",
  "cursor",
  "codex",
  "claude-code",
  "generic",
] as const

export interface McpSnippetInput {
  readonly client: McpClientKind
  readonly transport: McpTransportKind
  readonly mode: McpMode
  readonly endpointUrl: string
  readonly token?: string | null
  readonly cliName?: string
}

function stdioArgs(mode: McpMode): string[] {
  return mode === "standard" ? ["mcp"] : ["mcp", "serve", "--mode", mode]
}

export function renderMcpClientConfig(input: McpSnippetInput): string {
  const cmd = input.cliName ?? "rove"
  const args = stdioArgs(input.mode)
  const bearer = `Bearer ${input.token || "<YOUR_ROVE_MCP_TOKEN>"}`

  if (input.transport === "stdio") {
    switch (input.client) {
      case "claude-desktop":
      case "cursor":
      case "generic":
        return `${JSON.stringify(
          {
            mcpServers: {
              rove: { command: cmd, args },
            },
          },
          null,
          2,
        )}\n`
      case "claude-code":
        return `claude mcp add rove -- ${cmd} ${args.join(" ")}\n`
      case "codex":
        return ["[mcp_servers.rove]", `command = ${JSON.stringify(cmd)}`, `args = ${JSON.stringify(args)}`, ""].join(
          "\n",
        )
    }
  }

  switch (input.client) {
    case "claude-desktop":
    case "cursor":
    case "generic":
      return `${JSON.stringify(
        {
          mcpServers: {
            rove: {
              type: "http",
              url: input.endpointUrl,
              headers: {
                Authorization: bearer,
              },
            },
          },
        },
        null,
        2,
      )}\n`
    case "claude-code":
      return `claude mcp add --transport http rove ${input.endpointUrl} --header "Authorization: ${bearer}"\n`
    case "codex":
      return [
        "[mcp_servers.rove]",
        `url = ${JSON.stringify(input.endpointUrl)}`,
        `http_headers = { Authorization = ${JSON.stringify(bearer)} }`,
        "",
      ].join("\n")
  }
}
