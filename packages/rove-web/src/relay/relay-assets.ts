import type { RelayTransport } from "./relay-transport.ts"

export const CSS_ASSET = /url\((?<path>(?:\/relay-client)?\/assets\/[^)]+)\)/g
export const JS_ASSET =
  /new URL\((?<q>[`"'])(?<path>(?:\/relay-client)?\/assets\/[^`"']+?)(?<!\.wasm|\.js)\k<q>,location\.href\)\.href/g

export async function blobUrl(transport: RelayTransport, path: string, type?: string): Promise<string> {
  const res = await transport.fetch(path)
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`)
  const blobType = type ?? res.headers.get("content-type") ?? ""
  return URL.createObjectURL(new Blob([await res.arrayBuffer()], { type: blobType }))
}

export async function inlineAssets(
  transport: RelayTransport,
  text: string,
  pattern: RegExp,
  render: (blob: string) => string,
): Promise<string> {
  const paths = [...new Set([...text.matchAll(pattern)].map((m) => m.groups?.path ?? ""))]
  const blobs = new Map(await Promise.all(paths.map(async (p) => [p, await blobUrl(transport, p)] as const)))
  return text.replace(pattern, (...args) => render(blobs.get(args.at(-1).path) ?? ""))
}
