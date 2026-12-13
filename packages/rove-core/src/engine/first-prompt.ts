import { lstatSync } from "node:fs"
import { basename, dirname } from "node:path"
import { promptAttachmentsDir } from "../env.ts"
import { hostedScreen } from "./hosted-screen-readiness.ts"
import type { HostedSessionRpc } from "./hosted-session.ts"
import { encodePaste } from "./paste-readiness.ts"

interface ImagePrompt {
  readonly text: string
  readonly images: readonly string[]
}

export type FirstPrompt = string | ImagePrompt

// Only the composer's trailing attachment list can request a local file paste.
export function firstPromptImages(prompt: string): ImagePrompt | undefined {
  const start = prompt.lastIndexOf("\n\n")
  const refs = prompt.slice(start < 0 ? 0 : start + 2).split("\n")
  const images: string[] = []
  const other: string[] = []
  for (const [index, line] of refs.entries()) {
    const match = /^(images|pdf|files)\[(\d+)\]: (.+)$/.exec(line)
    if (!match || Number(match[2]) !== index) return
    const path = match[3] as string
    if (
      match[1] === "images" &&
      dirname(path) === promptAttachmentsDir() &&
      /^(attach|paste)-[^\p{Cc}]+\.(png|jpe?g|gif|webp)$/iu.test(basename(path)) &&
      lstatSync(path, { throwIfNoEntry: false })?.isFile()
    )
      images.push(path)
    else other.push(line)
  }
  if (!images.length) return
  const text = [start < 0 ? "" : prompt.slice(0, start), other.join("\n")].filter(Boolean).join("\n\n")
  return { text, images }
}

export async function pasteImages(
  rpc: HostedSessionRpc,
  key: string,
  images: readonly string[],
  ready: (screen: string, count: number) => boolean,
) {
  let bytes = 0
  for (let count = 0; count <= images.length; count++) {
    const deadline = Date.now() + 10000
    for (;;) {
      const screen = await hostedScreen(rpc, key)
      if (screen !== null && ready(screen, count)) break
      if (screen === null || Date.now() >= deadline)
        throw new Error(
          count ? `Engine did not acknowledge image ${count}, prompt not submitted` : "Image composer not ready",
        )
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    const path = images[count]
    if (path) {
      const data = encodePaste(path, true)
      await rpc.request("pty.write", { key, data })
      bytes += Buffer.byteLength(data)
    }
  }
  return bytes
}
