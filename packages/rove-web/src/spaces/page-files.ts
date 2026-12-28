import { textOf } from "../artifacts/artifact.ts"
import { type FileReply, bundlePage } from "../artifacts/page-bundle.ts"
import type { BridgeClient } from "../bridge.ts"
import { spaceSaid } from "./kept-writes.ts"

const KEPT = 2

export const saidBySpace = (err: unknown): boolean => spaceSaid(err) !== null

const pages = new WeakMap<BridgeClient, Map<string, Promise<string>>>()

async function load(client: BridgeClient, space: string, version: number): Promise<string> {
  const read = (path: string) => client.request<FileReply>("space.file", { space, version, path })
  const index = await read("index.html")
  const { html } = await bundlePage(textOf(index.base64), "index.html", (path) =>
    read(path).catch((err: unknown) => {
      if (saidBySpace(err)) return null
      throw err
    }),
  )
  return html
}

function kept(client: BridgeClient): Map<string, Promise<string>> {
  const known = pages.get(client)
  if (known) return known
  const made = new Map<string, Promise<string>>()
  pages.set(client, made)
  client.on("spaces", (data) => {
    const here = new Set((data as { spaces: readonly { space: string }[] }).spaces.map(({ space }) => space))
    for (const key of made.keys()) if (!here.has(key.slice(0, key.lastIndexOf("#")))) made.delete(key)
  })
  return made
}

export function pageOf(client: BridgeClient, space: string, version: number): Promise<string> {
  const all = kept(client)
  const key = `${space}#${version}`
  const page = all.get(key) ?? load(client, space, version)
  all.delete(key)
  all.set(key, page)
  page.catch(() => all.get(key) === page && all.delete(key))
  for (const old of all.keys()) if (all.size > KEPT) all.delete(old)
  return page
}
