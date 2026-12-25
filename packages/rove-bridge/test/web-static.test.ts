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

test("the relay page's files come packed or in parts, and only out of the asset folders", async () => {
  clearWebStaticCache()
  const root = mkdtempSync(join(tmpdir(), "rove-web-static-packed-"))
  try {
    for (const dir of ["assets", "relay-client/assets"]) mkdirSync(join(root, dir), { recursive: true })
    writeFileSync(join(root, "index.html"), "<!doctype html>")
    writeFileSync(join(root, "assets/font.woff2"), "0123456789")
    const js = "console.log(1)\n".repeat(200)
    writeFileSync(join(root, "relay-client/assets/index.js"), js)
    const get = async (path: string, range?: string) =>
      (await serveWebFile({ root }, new Request(`http://x${path}`, range ? { headers: { range } } : {}))) as Response
    const gz = await get("/packed/relay-client/assets/index.js.gz")
    expect(gz.headers.get("Content-Encoding")).toBeNull()
    expect(new TextDecoder().decode(Bun.gunzipSync(new Uint8Array(await gz.arrayBuffer())))).toBe(js)
    expect(await (await get("/packed/relay-client/assets/index.js")).text()).toBe(js)
    const part = await get("/packed/assets/font.woff2", "bytes=8-99")
    expect([part.status, part.headers.get("Content-Range"), await part.text()]).toEqual([206, "bytes 8-9/10", "89"])
    expect((await get("/packed/assets/font.woff2", "bytes=10-20")).status).toBe(416)
    expect((await get("/packed/assets/gone.woff2")).status).toBe(404)
    expect(await (await get("/packed/index.html")).text()).toBe("<!doctype html>")
    for (const up of ["..%2F..%2F", "..%5C..%5C"])
      expect((await get(`/packed/assets/${up}index.html`, "bytes=0-3")).status).not.toBe(206)
    writeFileSync(join(root, "assets/a\\b.woff2"), "0123")
    expect((await get("/packed/assets/a%5Cb.woff2", "bytes=0-3")).status).not.toBe(206)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("the page may frame other ports of the host it was opened at, over plain http and at no other host", async () => {
  const root = mkdtempSync(join(tmpdir(), "rove-web-static-"))
  try {
    writeFileSync(join(root, "index.html"), "<!doctype html>")
    const frames = async (url: string, headers: Record<string, string> = {}) =>
      /frame-src ([^;]*)/.exec(
        (await serveWebFile({ root }, new Request(url, { headers })))?.headers.get("Content-Security-Policy") ?? "",
      )?.[1]
    const always = "https: http://localhost:* http://127.0.0.1:*"
    expect(await frames("http://mac.local:7878/")).toBe(`${always} http://mac.local:* 'self' blob:`)
    expect(await frames("http://rove.example.com/", { "X-Forwarded-Proto": "https" })).toBe(`${always} 'self' blob:`)
    expect(await frames("http://[fe80::1]:7878/")).toBe(`${always} 'self' blob:`)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
