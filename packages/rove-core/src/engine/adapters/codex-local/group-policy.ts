type Json = Record<string, unknown>

export const GROUP_POLICY = {
  approval: "never",
  sandbox: "read-only",
  policy: { type: "readOnly", networkAccess: false },
}
export const ASKING_POLICY = { ...GROUP_POLICY, approval: "on-request" }
export const CODEX_GROUP_CONFIG = {
  features: { shell_tool: false, apps: false, plugins: false, memories: false, image_generation: false },
  web_search: "disabled",
}

export async function groupConfig(call: (method: string, params: Json) => Promise<Json>, cwd: string): Promise<Json> {
  const read = await call("config/read", { cwd }).catch(() => null)
  const config = read?.config
  const servers =
    typeof config === "object" && config !== null && Object.keys(config).length > 0
      ? (config as Json).mcp_servers
      : null
  if (servers === null || (servers !== undefined && (typeof servers !== "object" || Array.isArray(servers))))
    throw new Error("A group reply needs Codex's MCP servers turned off, and its config could not be read")
  const off = Object.fromEntries(Object.keys(servers ?? {}).map((name) => [name, { enabled: false }]))
  return { ...CODEX_GROUP_CONFIG, mcp_servers: off }
}
