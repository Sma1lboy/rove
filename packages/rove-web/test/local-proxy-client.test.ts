import { afterEach, describe, expect, test } from "bun:test"
import {
  approveProxyPort,
  buildProxyFrameUrl,
  clearProxyTestState,
  isProxyPortApproved,
} from "../src/local-proxy-client.ts"
import { MAX_RELAY_PROXY_BODY_BYTES, type Tunnel, relayTransport } from "../src/relay-adapters.ts"

afterEach(() => {
  clearProxyTestState()
})

describe("local-proxy-client helpers", () => {
  test("tracks session-approved ports and builds proxy frame URLs preserving path, query, and hash", () => {
    expect(isProxyPortApproved(3430)).toBe(false)
    approveProxyPort(3430)
    expect(isProxyPortApproved(3430)).toBe(true)
    expect(
      buildProxyFrameUrl(
        { grant: "abc1234567890def", port: 3430, basePath: "/__port/abc1234567890def/" },
        "http://localhost:3430/sessions/1?view=log#tail",
      ),
    ).toBe("/__port/abc1234567890def/sessions/1?view=log#tail")
  })

  test("relayTransport.fetchStream streams chunks and caps oversized bodies at 413 without hitting the tunnel", async () => {
    let tunnelCalls = 0
    const fakeTunnel: Tunnel = {
      state: "ready",
      connect: async () => {},
      fetch: async (_path, init) => {
        tunnelCalls += 1
        init?.onHeaders?.(200, { "content-type": "text/event-stream" })
        init?.onChunk?.(new TextEncoder().encode("data: hi\n\n"))
        return {
          status: 200,
          headers: { "content-type": "text/event-stream" },
          text: () => "data: hi\n\n",
          json: () => ({}),
          bytes: () => new TextEncoder().encode("data: hi\n\n"),
        } as unknown as Awaited<ReturnType<Tunnel["fetch"]>>
      },
      openSocket: async () => ({}) as unknown as Awaited<ReturnType<Tunnel["openSocket"]>>,
    }
    const transport = relayTransport(fakeTunnel)
    const seen: string[] = []
    let status = 0
    await transport.fetchStream?.("/__port/grant123456789012/events", {
      onHeaders: (s) => {
        status = s
      },
      onChunk: (c) => seen.push(new TextDecoder().decode(c)),
    })
    expect(status).toBe(200)
    expect(seen).toEqual(["data: hi\n\n"])
    expect(tunnelCalls).toBe(1)

    let bigStatus = 0
    await transport.fetchStream?.("/__port/grant123456789012/upload", {
      method: "POST",
      body: new Uint8Array(MAX_RELAY_PROXY_BODY_BYTES + 1),
      onHeaders: (s) => {
        bigStatus = s
      },
    })
    expect(bigStatus).toBe(413)
    expect(tunnelCalls).toBe(1)
  })
})
