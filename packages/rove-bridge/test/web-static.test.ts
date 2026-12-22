import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { clearWebStaticCache, prewarmWebFiles, relayHeadersFile, serveWebFile } from "../src/transport/web-static.ts"

test("the widget and artifact frames are served sandboxed with no network, and nothing else gets that policy", async () => {
  const root = mkdtempSync(join(tmpdir(), "rove-web-static-"))
  try {
    for (const name of ["widget-frame.html", "artifact-frame.html", "index.html"])
      writeFileSync(join(root, name), "<!doctype html>")
    const policy = async (path: string): Promise<string> =>
      (await serveWebFile({ root }, new Request(`http://x${path}`)))?.headers.get("Content-Security-Policy") ?? ""
    for (const path of ["/widget-frame.html", "/artifact-frame.html"]) {
      const frame = await policy(path)
      expect(frame).toContain("sandbox allow-scripts;")
      expect(frame).not.toContain("allow-same-origin")
      expect(frame).toContain("default-src 'none'")
      expect(frame).not.toMatch(/https?:|wss?:|\*|connect-src(?! 'none')|frame-src(?! 'none')/)
      expect(frame).toContain("frame-ancestors 'self'")
    }
    expect(await policy("/index.html")).toContain("frame-ancestors 'none'")
    expect(await policy("/index.html")).toMatch(/frame-src [^;]*blob:/)

    const relay = new Map(
      relayHeadersFile()
        .trim()
        .split(/\n\n/)
        .map((rule) => {
          const [path, ...lines] = rule.split("\n")
          return [path, new Headers(lines.map((line) => line.trim().split(/: (.*)/, 2) as [string, string]))] as const
        }),
    )
    for (const path of ["/widget-frame.html", "/artifact-frame.html"]) {
      const direct = await policy(path)
      expect(relay.get(path)?.get("Content-Security-Policy")).toBe(direct)
      expect(relay.get(path.replace(".html", ""))?.get("Content-Security-Policy")).toBe(direct)
    }
    expect(relay.get("/")?.get("Content-Security-Policy")).toBe("frame-ancestors 'none'")
    expect(relay.get("/*")?.get("X-Content-Type-Options")).toBe("nosniff")
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("serveWebFile emits Server-Timing for disk, ram-br, ram-gz, ram-raw, and ram-304", async () => {
  clearWebStaticCache()
  const root = mkdtempSync(join(tmpdir(), "rove-web-static-timing-"))
  try {
    mkdirSync(join(root, "assets"), { recursive: true })
    writeFileSync(join(root, "index.html"), "<!doctype html><html><body>hello</body></html>")
    writeFileSync(join(root, "assets", "shared-abc.js"), `export const x = "${"a".repeat(2048)}";\n`)

    const cold = await serveWebFile(
      { root },
      new Request("http://x/index.html", { headers: { "Accept-Encoding": "br" } }),
    )
    expect(cold?.status).toBe(200)
    expect(cold?.headers.get("Server-Timing")).toMatch(/^static;desc="disk";dur=\d+\.\d{2}$/)

    const ramBr = await serveWebFile(
      { root },
      new Request("http://x/index.html", { headers: { "Accept-Encoding": "br" } }),
    )
    expect(ramBr?.headers.get("Content-Encoding")).toBe("br")
    expect(ramBr?.headers.get("Server-Timing")).toMatch(/^static;desc="ram-br";dur=\d+\.\d{2}$/)

    const ramGz = await serveWebFile(
      { root },
      new Request("http://x/index.html", { headers: { "Accept-Encoding": "gzip" } }),
    )
    expect(ramGz?.headers.get("Content-Encoding")).toBe("gzip")
    expect(ramGz?.headers.get("Server-Timing")).toMatch(/^static;desc="ram-gz";dur=\d+\.\d{2}$/)

    const ramRaw = await serveWebFile({ root }, new Request("http://x/index.html"))
    expect(ramRaw?.headers.get("Content-Encoding")).toBeNull()
    expect(ramRaw?.headers.get("Server-Timing")).toMatch(/^static;desc="ram-raw";dur=\d+\.\d{2}$/)

    const etag = ramBr?.headers.get("ETag") ?? ""
    const ram304 = await serveWebFile(
      { root },
      new Request("http://x/index.html", { headers: { "If-None-Match": etag } }),
    )
    expect(ram304?.status).toBe(304)
    expect(ram304?.headers.get("Server-Timing")).toMatch(/^static;desc="ram-304";dur=\d+\.\d{2}$/)

    clearWebStaticCache()
    await prewarmWebFiles({ root })
    const fastAsset = await serveWebFile(
      { root },
      new Request("http://x/assets/shared-abc.js", { headers: { "Accept-Encoding": "br" } }),
    )
    expect(fastAsset?.status).toBe(200)
    expect(fastAsset?.headers.get("Content-Encoding")).toBe("br")
    expect(fastAsset?.headers.get("Server-Timing")).toMatch(/^static;desc="ram-br";dur=\d+\.\d{2}$/)

    const fast304 = await serveWebFile(
      { root },
      new Request("http://x/assets/shared-abc.js", {
        headers: { "If-None-Match": fastAsset?.headers.get("ETag") ?? "" },
      }),
    )
    expect(fast304?.status).toBe(304)
    expect(fast304?.headers.get("Server-Timing")).toMatch(/^static;desc="ram-304";dur=\d+\.\d{2}$/)
  } finally {
    clearWebStaticCache()
    rmSync(root, { recursive: true, force: true })
  }
})
