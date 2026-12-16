import { expect, test } from "bun:test"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { serveWebFile } from "../src/transport/web-static.ts"

test("the widget frame is served sandboxed with no network, and nothing else gets that policy", async () => {
  const root = mkdtempSync(join(tmpdir(), "rove-web-static-"))
  for (const name of ["widget-frame.html", "index.html"]) writeFileSync(join(root, name), "<!doctype html>")
  const policy = async (path: string): Promise<string> =>
    (await serveWebFile({ root }, new Request(`http://x${path}`)))?.headers.get("Content-Security-Policy") ?? ""
  const frame = await policy("/widget-frame.html")
  expect(frame).toContain("sandbox allow-scripts;")
  expect(frame).not.toContain("allow-same-origin")
  expect(frame).toContain("default-src 'none'")
  expect(frame).not.toContain("connect-src")
  expect(await policy("/index.html")).toContain("frame-ancestors 'none'")
})
