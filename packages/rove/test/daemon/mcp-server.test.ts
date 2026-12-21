import { mkdtempSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { handleMcpPayload } from "@sma1lboy/rove-api/cli/mcp/server.ts"
import { ROVE_API_VERSION } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { McpServerController } from "@sma1lboy/rove-daemon/mcp/controller.ts"
import { startMcpHttpServer } from "@sma1lboy/rove-daemon/mcp/server.ts"
import { defaultMcpTokenPath } from "@sma1lboy/rove-daemon/mcp/token.ts"
import type { McpConfigurePatch, McpMode, McpServerConfig, McpServerStatus } from "@sma1lboy/rove-daemon/mcp/types.ts"
import { afterEach, describe, expect, it } from "vitest"
import { dispatch, fakeCtx } from "./handler-test-context.ts"

const cleanups: Array<() => Promise<void> | void> = []

afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()?.()
  }
})

function tempHomeDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "rove-mcp-test-"))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

async function rpcPost(
  url: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; json: unknown; headers: Headers }> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  })
  const text = await res.text()
  return { status: res.status, json: text ? JSON.parse(text) : null, headers: res.headers }
}

describe("opt-in MCP HTTP server and controller", () => {
  it("stays disabled by default and opens no port until explicitly enabled", async () => {
    const homeDir = tempHomeDir()
    let state: Partial<McpServerConfig> | undefined
    const controller = new McpServerController({
      loadConfig: () => state,
      homeDir,
      handlePayload: async () => null,
    })
    cleanups.push(() => controller.close())

    await controller.start()
    expect(controller.isRunning()).toBe(false)
    expect(controller.status()).toMatchObject({
      enabled: false,
      running: false,
      host: "127.0.0.1",
      configuredPort: 7879,
      port: null,
      endpointUrl: null,
      mode: "full",
      tokenConfigured: false,
      lastError: null,
    })
  })

  it("refuses non-loopback bind hosts", async () => {
    await expect(
      startMcpHttpServer({
        host: "0.0.0.0" as "127.0.0.1",
        port: 0,
        mode: "standard",
        token: "a".repeat(40),
        handlePayload: async () => null,
      }),
    ).rejects.toThrow(/loopback/)
  })

  it("enforces Bearer auth, loopback Host/Origin checks, permission tiers, audit log, and token rotation", async () => {
    const homeDir = tempHomeDir()
    const invoked: Array<{ verb: string; params: Record<string, unknown>; machine?: string }> = []
    const audits: string[] = []
    let config: McpServerConfig = { enabled: true, host: "127.0.0.1", port: 0, mode: "standard" }
    let stateChanges = 0

    const controller = new McpServerController({
      loadConfig: () => config,
      homeDir,
      onStateChange: () => {
        stateChanges++
      },
      handlePayload: (payload, mode) =>
        handleMcpPayload(payload, {
          mode,
          transportLabel: "http",
          onAudit: (line) => audits.push(line),
          invoke: async (verb, params, machine) => {
            invoked.push({ verb, params, machine })
            return { apiVersion: ROVE_API_VERSION, ok: true, result: { verb, params, machine: machine ?? null } }
          },
        }),
    })
    cleanups.push(() => controller.close())

    await controller.start()
    const status = controller.status()
    expect(status.running).toBe(true)
    expect(status.endpointUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
    expect(stateChanges).toBe(1)

    const tokenPath = defaultMcpTokenPath(homeDir)
    if (process.platform !== "win32") {
      expect(statSync(tokenPath).mode & 0o777).toBe(0o600)
    }
    const initialToken = controller.tokenInfo(false).token
    const url = status.endpointUrl as string

    const unauth = await rpcPost(url, { jsonrpc: "2.0", id: 1, method: "ping" })
    expect(unauth.status).toBe(401)
    expect(unauth.headers.get("www-authenticate")).toContain("Bearer")

    const badOrigin = await rpcPost(
      url,
      { jsonrpc: "2.0", id: 1, method: "ping" },
      { authorization: `Bearer ${initialToken}`, origin: "https://evil.example" },
    )
    expect(badOrigin.status).toBe(403)

    const getRes = await fetch(url, { headers: { authorization: `Bearer ${initialToken}` } })
    expect(getRes.status).toBe(405)
    expect(getRes.headers.get("allow")).toBe("POST")

    const notFound = await fetch(url.replace("/mcp", "/other"), {
      headers: { authorization: `Bearer ${initialToken}` },
    })
    expect(notFound.status).toBe(404)

    const authHeader = { authorization: `Bearer ${initialToken}` }
    const init = await rpcPost(
      url,
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } },
      authHeader,
    )
    expect(init.status).toBe(200)
    expect((init.json as { result: { protocolVersion: string; serverInfo: { name: string } } }).result).toMatchObject({
      protocolVersion: "2025-06-18",
      serverInfo: { name: "rove" },
    })

    const notify = await rpcPost(url, { jsonrpc: "2.0", method: "notifications/initialized" }, authHeader)
    expect(notify.status).toBe(202)

    const listStandard = await rpcPost(url, { jsonrpc: "2.0", id: 2, method: "tools/list" }, authHeader)
    const standardNames = (listStandard.json as { result: { tools: Array<{ name: string }> } }).result.tools.map(
      (tool) => tool.name,
    )
    expect(standardNames).toContain("rove_list")
    expect(standardNames).toContain("rove_add")
    expect(standardNames).toContain("rove_panel_show")
    expect(standardNames).toContain("rove_schema")
    expect(standardNames).toContain("rove_invoke")
    expect(standardNames).not.toContain("rove_delete")
    expect(standardNames).not.toContain("rove_land")

    const allowedPanelShow = await rpcPost(
      url,
      {
        jsonrpc: "2.0",
        id: 201,
        method: "tools/call",
        params: { name: "rove_panel_show", arguments: { view: "browser", url: "http://localhost:5173" } },
      },
      authHeader,
    )
    expect((allowedPanelShow.json as { result: { isError?: boolean } }).result.isError).toBeUndefined()

    const allowedWebNav = await rpcPost(
      url,
      {
        jsonrpc: "2.0",
        id: 202,
        method: "tools/call",
        params: {
          name: "rove_invoke",
          arguments: { verb: "web", params: { action: "nav", url: "http://localhost:5173" } },
        },
      },
      authHeader,
    )
    expect((allowedWebNav.json as { result: { isError?: boolean } }).result.isError).toBeUndefined()

    const blockedWebEval = await rpcPost(
      url,
      {
        jsonrpc: "2.0",
        id: 203,
        method: "tools/call",
        params: {
          name: "rove_invoke",
          arguments: { verb: "web", params: { action: "eval", expr: "document.cookie" } },
        },
      },
      authHeader,
    )
    const blockedEvalBody = blockedWebEval.json as { result: { isError: boolean; content: Array<{ text: string }> } }
    expect(blockedEvalBody.result.isError).toBe(true)
    expect(blockedEvalBody.result.content[0]?.text).toContain("MCP_FORBIDDEN")

    const blockedWebBatchEval = await rpcPost(
      url,
      {
        jsonrpc: "2.0",
        id: 204,
        method: "tools/call",
        params: {
          name: "rove_invoke",
          arguments: { verb: "web", params: { action: "batch", steps: '[{"action":"eval","expr":"1"}]' } },
        },
      },
      authHeader,
    )
    expect((blockedWebBatchEval.json as { result: { isError: boolean } }).result.isError).toBe(true)

    const blockedDestructive = await rpcPost(
      url,
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "rove_invoke", arguments: { verb: "delete", params: { "task-id": "t1" } } },
      },
      authHeader,
    )
    const blockedBody = blockedDestructive.json as { result: { isError: boolean; content: Array<{ text: string }> } }
    expect(blockedBody.result.isError).toBe(true)
    expect(blockedBody.result.content[0]?.text).toContain("MCP_FORBIDDEN")

    const allowedRead = await rpcPost(
      url,
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "rove_list", arguments: { machine: "local" } },
      },
      authHeader,
    )
    expect((allowedRead.json as { result: { isError?: boolean } }).result.isError).toBeUndefined()
    expect(invoked.at(-1)).toEqual({ verb: "list", params: {}, machine: "local" })

    config = { ...config, mode: "full" }
    await controller.reload()
    const allowedDelete = await rpcPost(
      url,
      {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "rove_delete", arguments: { "task-id": "t1" } },
      },
      authHeader,
    )
    expect((allowedDelete.json as { result: { isError?: boolean } }).result.isError).toBeUndefined()
    expect(audits).toHaveLength(1)
    expect(audits[0]).toContain("verb=delete")
    expect(audits[0]).toContain("task-id=t1")

    const allowedWebFetch = await rpcPost(
      url,
      {
        jsonrpc: "2.0",
        id: 501,
        method: "tools/call",
        params: {
          name: "rove_invoke",
          arguments: { verb: "web", params: { action: "fetch", url: "https://example.com" } },
        },
      },
      authHeader,
    )
    expect((allowedWebFetch.json as { result: { isError?: boolean } }).result.isError).toBeUndefined()
    expect(audits).toHaveLength(2)
    expect(audits[1]).toContain("verb=web")
    expect(audits[1]).toContain("action=fetch")

    config = { ...config, mode: "readonly" }
    await controller.reload()
    const blockedWrite = await rpcPost(
      url,
      {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: { name: "rove_add", arguments: { repo: "/repo", prompt: "hi" } },
      },
      authHeader,
    )
    expect((blockedWrite.json as { result: { isError: boolean } }).result.isError).toBe(true)

    const rotated = controller.tokenInfo(true).token
    expect(rotated).not.toBe(initialToken)
    expect((await rpcPost(url, { jsonrpc: "2.0", id: 7, method: "ping" }, authHeader)).status).toBe(401)
    expect(
      (await rpcPost(url, { jsonrpc: "2.0", id: 8, method: "ping" }, { authorization: `Bearer ${rotated}` })).status,
    ).toBe(200)

    config = { ...config, enabled: false }
    await controller.reload()
    expect(controller.isRunning()).toBe(false)
    expect(stateChanges).toBe(2)
  })

  it("handles daemon mcp.* RPCs cleanly", async () => {
    const homeDir = tempHomeDir()
    let saved: McpServerConfig = { enabled: false, host: "127.0.0.1", port: 0, mode: "standard" }
    const controller = new McpServerController({
      loadConfig: () => saved,
      homeDir,
      handlePayload: async () => null,
    })
    cleanups.push(() => controller.close())

    const { ctx } = fakeCtx()
    const mcpCtx = {
      ...ctx,
      mcp: controller,
      runtime: {
        ...ctx.runtime,
        loadMcpConfig: () => saved,
        patchMcpConfig: (patch: McpConfigurePatch) => {
          saved = {
            ...saved,
            ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
            ...(patch.host !== undefined ? { host: patch.host } : {}),
            ...(patch.port !== undefined ? { port: patch.port } : {}),
            ...(patch.mode !== undefined ? { mode: patch.mode as McpMode } : {}),
          }
          return saved
        },
      },
    }

    const before = (await dispatch("mcp.status", {}, mcpCtx)) as McpServerStatus
    expect(before.enabled).toBe(false)
    expect(before.running).toBe(false)

    const enabled = (await dispatch(
      "mcp.configure",
      { enabled: true, port: 0, mode: "readonly" },
      mcpCtx,
    )) as McpServerStatus
    expect(enabled.enabled).toBe(true)
    expect(enabled.running).toBe(true)
    expect(enabled.mode).toBe("readonly")

    const tok1 = (await dispatch("mcp.token", {}, mcpCtx)) as { token: string }
    const tok2 = (await dispatch("mcp.rotateToken", {}, mcpCtx)) as { token: string }
    expect(tok1.token).not.toBe(tok2.token)

    await expect(dispatch("mcp.configure", { host: "0.0.0.0" }, mcpCtx)).rejects.toThrow(/BAD_ARGS/)

    const disabled = (await dispatch("mcp.configure", { enabled: false }, mcpCtx)) as McpServerStatus
    expect(disabled.enabled).toBe(false)
    expect(disabled.running).toBe(false)
  })
})
