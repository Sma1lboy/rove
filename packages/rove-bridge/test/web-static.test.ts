import { expect, test } from "bun:test"
import { resolve } from "node:path"
import { serveWebFile } from "../src/web-static.ts"

const root = resolve(import.meta.dirname, "../../rove-web/public")
const policy = async (path: string): Promise<string> =>
  (await serveWebFile({ root }, new Request(`http://x${path}`)))?.headers.get("Content-Security-Policy") ?? ""

test("the widget frame is served sandboxed with no network, and nothing else gets that policy", async () => {
  const frame = await policy("/widget-frame.html")
  expect(frame).toContain("sandbox allow-scripts;")
  expect(frame).not.toContain("allow-same-origin")
  expect(frame).toContain("default-src 'none'")
  expect(frame).not.toContain("connect-src")
  expect(await policy("/manifest.webmanifest")).toContain("frame-ancestors 'none'")
  const inside = await Bun.file(resolve(root, "widget-frame.html")).text()
  expect(inside).toContain(`content="default-src 'none'; script-src 'unsafe-inline'; worker-src blob:;`)
})
