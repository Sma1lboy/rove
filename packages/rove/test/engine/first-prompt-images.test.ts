import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type HostedSessionRpc, writeHostedPrompt } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { buildEngineSessionLaunch } from "@sma1lboy/rove-core/engine/session/session-launch.ts"
import { appendAttachmentRefs, stagePromptImage } from "@sma1lboy/rove-core/lib/node/attachments.ts"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { INPUT_SCREEN } from "./input-screen.ts"

const RULE = "─".repeat(40)

let home: string
let images: string[]
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-images-"))
  vi.stubEnv("ROVE_HOME_DIR", home)
  images = ["a.png", "b.jpg"].map((name) => {
    const path = join(home, name)
    writeFileSync(path, "fixture")
    return stagePromptImage(path)
  })
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})
function launch(vendor: string, prompt = appendAttachmentRefs("Compare", [images[0]!, "/path/doc.pdf", images[1]!])) {
  return buildEngineSessionLaunch({
    task: { id: "task", vendor, repo: home },
    worktreePath: home,
    argv: [vendor],
    shell: "/bin/sh",
    promptIntent: { kind: "new-task", prompt },
  })
}

test("Codex attaches images in order while other files stay in the prompt", () => {
  const result = launch("codex")
  expect(result.firstMessage).toBeUndefined()
  expect(result.command.at(-1)).toContain(
    `'--image=${images[0]}' '--image=${images[1]}' '--' 'Compare\n\npdf[1]: /path/doc.pdf'`,
  )
})
test.each(["claude", "antigravity"])("%s confirms every image before a single submit", async (vendor) => {
  const result = launch(vendor)
  expect(result.command.at(-1)).not.toContain(images[0])
  const message = result.firstMessage
  if (!message || typeof message === "string") throw new Error("missing image prompt")
  const writes: string[] = []
  const request = vi.fn().mockImplementation(async (name: string, args: { data: string }) => {
    if (name === "pty.write") return writes.push(args.data)
    const count = writes.length
    const screen =
      vendor === "claude"
        ? `${RULE}\r\n❯ [Image #${count}]\r\n${RULE}`
        : `${RULE}\r\n> input\r\n${RULE}\r\n? for shortcuts\r\n📎 ${count} media attached`
    return { alive: true, data: Buffer.from(screen).toString("base64") }
  })
  await writeHostedPrompt({ request }, result.key, message.text, { ready: true, vendor, images: message.images })
  expect(writes).toEqual(
    [...images, "Compare\n\npdf[1]: /path/doc.pdf"].map((value) => `\x1b[200~${value}\x1b[201~`).concat("\r"),
  )
})
test("unrecognized engines, external paths, symlinks and pasted examples stay text", () => {
  const link = join(home, ".rove", "attachments", "paste-link.png")
  symlinkSync(join(home, "a.png"), link)
  for (const prompt of [
    appendAttachmentRefs("Look", [link, join(home, "a.png")]),
    `images[0]: ${images[0]}\nexample`,
  ]) {
    expect(launch("claude", prompt).command.at(-1)).toContain(prompt)
  }
  expect(launch("pi").command.at(-1)).toContain("images[0]:")
})
test("an exit before acknowledgement leaves the prompt unsent", async () => {
  let wrote = false
  const request = vi.fn(async (name: string) => {
    if (name === "pty.list") return { sessions: [] }
    if (name === "pty.write") {
      wrote = true
      return {}
    }
    return wrote ? { alive: false } : { alive: true, data: Buffer.from(INPUT_SCREEN).toString("base64") }
  }) as unknown as HostedSessionRpc["request"] & { mock: { calls: unknown[][] } }
  await expect(
    writeHostedPrompt({ request }, "key", "Compare", { vendor: "claude", ready: true, images }),
  ).rejects.toThrow("acknowledge")
  expect(request.mock.calls.filter(([name]) => name === "pty.write")).toHaveLength(1)
})
