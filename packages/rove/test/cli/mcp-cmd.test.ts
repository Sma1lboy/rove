import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PassThrough } from "node:stream"
import { runMcpStdio } from "@sma1lboy/rove-api/cli/mcp/stdio.ts"
import { loadMcpConfig } from "@sma1lboy/rove-core/state/integrations/mcp.ts"
import { ROVE_API_VERSION } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { runMcpSubcommand } from "../../src/cli/commands/mcp-cmd.ts"

let tempHome = ""
const prevHome = process.env.ROVE_HOME_DIR

beforeEach(() => {
  tempHome = mkdtempSync(join(tmpdir(), "rove-mcp-cli-"))
  process.env.ROVE_HOME_DIR = tempHome
})

afterEach(() => {
  if (prevHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = prevHome
  rmSync(tempHome, { recursive: true, force: true })
})

function captureCli(opts: { readonly onServe?: (mode: string) => void } = {}) {
  let out = ""
  let err = ""
  let exitCode: number | null = null
  const run = async (argv: readonly string[]) => {
    out = ""
    err = ""
    exitCode = null
    try {
      await runMcpSubcommand(argv, {
        stdout: {
          write: (s: string) => {
            out += s
            return true
          },
        },
        stderr: {
          write: (s: string) => {
            err += s
            return true
          },
        },
        exit: (code: number) => {
          exitCode = code
          throw new Error(`EXIT:${code}`)
        },
        daemonRequest: async () => {
          throw new Error("offline")
        },
        ...(opts.onServe
          ? {
              runStdio: async (stdioOpts) => {
                opts.onServe?.(stdioOpts.mode)
              },
            }
          : {}),
      })
    } catch (e) {
      if (!(e instanceof Error && e.message.startsWith("EXIT:"))) throw e
    }
    return { out, err, exitCode }
  }
  return { run }
}

describe("rove mcp CLI", () => {
  it("defaults to stdio serve on bare invocation and honors mode flags", async () => {
    const served: string[] = []
    const cli = captureCli({ onServe: (mode) => served.push(mode) })

    expect((await cli.run([])).exitCode).toBeNull()
    expect((await cli.run(["--readonly"])).exitCode).toBeNull()
    expect((await cli.run(["serve", "--mode", "standard"])).exitCode).toBeNull()
    expect((await cli.run(["serve", "--allow-destructive"])).exitCode).toBeNull()
    expect(served).toEqual(["full", "readonly", "standard", "full"])

    expect((await cli.run(["serve", "--readonly", "--allow-destructive"])).exitCode).toBe(2)
    expect((await cli.run(["enable", "--host", "0.0.0.0"])).exitCode).toBe(2)
    expect((await cli.run(["bogus"])).exitCode).toBe(2)
  })

  it("manages opt-in HTTP config, token rotation, client snippets, and tool listing", async () => {
    const cli = captureCli()

    const initial = await cli.run(["status", "--json"])
    expect(initial.exitCode).toBeNull()
    expect(JSON.parse(initial.out)).toMatchObject({ enabled: false, running: false, mode: "full" })

    const enabled = await cli.run(["enable", "--port", "7890", "--mode", "readonly"])
    expect(enabled.exitCode).toBeNull()
    expect(loadMcpConfig()).toEqual({ enabled: true, host: "127.0.0.1", port: 7890, mode: "readonly" })

    const tok1 = (await cli.run(["token"])).out.trim()
    expect(tok1.length).toBeGreaterThanOrEqual(32)
    const tok2 = (await cli.run(["token", "--rotate"])).out.trim()
    expect(tok2).not.toBe(tok1)

    const maskedCfg = await cli.run(["config", "--client", "claude-desktop", "--transport", "http"])
    expect(maskedCfg.out).toContain("<YOUR_ROVE_MCP_TOKEN>")
    expect(maskedCfg.out).not.toContain(tok2)

    const revealedCfg = await cli.run(["config", "--client", "codex", "--transport", "http", "--show-token"])
    expect(revealedCfg.out).toContain("[mcp_servers.rove]")
    expect(revealedCfg.out).toContain(`Bearer ${tok2}`)

    const readonlyTools = JSON.parse((await cli.run(["tools", "--mode", "readonly", "--json"])).out) as {
      tools: Array<{ name: string }>
    }
    expect(readonlyTools.tools.map((t) => t.name)).not.toContain("rove_add")
    expect(readonlyTools.tools.map((t) => t.name)).toContain("rove_list")

    const fullTools = JSON.parse((await cli.run(["tools", "--mode", "full", "--json"])).out) as {
      tools: Array<{ name: string }>
    }
    expect(fullTools.tools.map((t) => t.name)).toContain("rove_delete")

    const disabled = await cli.run(["disable"])
    expect(disabled.exitCode).toBeNull()
    expect(loadMcpConfig().enabled).toBe(false)
  })

  it("serves JSON-RPC 2.0 over stdio cleanly and exits on EOF", async () => {
    const input = new PassThrough()
    const lines: string[] = []
    let buffer = ""
    const output = {
      write(chunk: string | Uint8Array): boolean {
        buffer += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8")
        for (;;) {
          const nl = buffer.indexOf("\n")
          if (nl === -1) break
          lines.push(buffer.slice(0, nl))
          buffer = buffer.slice(nl + 1)
        }
        return true
      },
    }

    const run = runMcpStdio({
      mode: "standard",
      input,
      output,
      errorOutput: { write: () => true },
      invoke: async (verb, params) => ({
        apiVersion: ROVE_API_VERSION,
        ok: true,
        result: { echoedVerb: verb, echoedParams: params },
      }),
    })

    input.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })}\n`)
    input.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`)
    input.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "rove_schema", arguments: { verb: "list" } },
      })}\n`,
    )
    input.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "rove_list", arguments: {} },
      })}\n`,
    )
    input.end()
    await run

    expect(lines).toHaveLength(3)
    const replies = lines.map((l) => JSON.parse(l) as { id: number; result?: { content?: Array<{ text: string }> } })
    expect(replies[0]?.id).toBe(1)
    expect(replies[1]?.id).toBe(2)
    expect(replies[1]?.result?.content?.[0]?.text).toContain('"name": "list"')
    expect(replies[2]?.id).toBe(3)
    expect(replies[2]?.result?.content?.[0]?.text).toContain('"echoedVerb": "list"')
  })
})
