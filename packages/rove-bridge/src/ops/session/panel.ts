import { checkFrame } from "@sma1lboy/rove-daemon/daemon/frame-check"
import { BridgeError } from "../../transport/protocol.ts"
import { flag, taskId } from "../args.ts"
import type { BridgeApi, OpTable } from "../types.ts"

const URL_MAX = 2048
const PAGE_TIMEOUT_MS = 1500

interface Listener {
  readonly port: number
  readonly host: string
  readonly pid: number
  readonly command: string
  readonly url: string
}

export interface PagePort {
  readonly port: number
  readonly url: string
  readonly command: string
}

async function servesPage(l: Listener): Promise<boolean | undefined> {
  const local = l.url.startsWith("http://localhost:")
  const target = local ? `http://${l.host.includes(":") ? "[::1]" : "127.0.0.1"}:${l.port}/` : l.url
  try {
    const res = await fetch(target, { headers: { accept: "text/html" }, signal: AbortSignal.timeout(PAGE_TIMEOUT_MS) })
    void res.body?.cancel()
    return (res.headers.get("content-type") ?? "").includes("text/html")
  } catch {
    return undefined
  }
}

const answered = new Map<string, boolean>()

export async function pagePorts(api: BridgeApi, id: string, probe = servesPage, seen = answered): Promise<PagePort[]> {
  if (api.machineOf?.(id) !== undefined) return []
  const res = await api.verb<{ ports?: readonly Listener[] | null }>("ports", [flag("task-id", id)])
  const pages = new Map<number, PagePort>()
  await Promise.all(
    (res.ports ?? []).map(async (l) => {
      const key = `${l.pid}:${l.port}`
      const page = seen.get(key) ?? (await probe(l))
      if (page === undefined) return
      seen.set(key, page)
      if (page) pages.set(l.port, { port: l.port, url: l.url, command: l.command })
    }),
  )
  return [...pages.values()].sort((a, b) => a.port - b.port)
}

export const panelOps: OpTable = {
  "browser.probe": {
    kind: "read",
    destructive: false,
    wraps: "frame probe (HTTPS HEAD to a public address; reads X-Frame-Options and CSP frame-ancestors)",
    async run(a) {
      const { url, origin } = a
      if (typeof url !== "string" || url.length === 0 || url.length > URL_MAX) {
        throw new BridgeError("BAD_ARGS", "url must be a URL string")
      }
      if (origin !== undefined && (typeof origin !== "string" || origin.length > URL_MAX)) {
        throw new BridgeError("BAD_ARGS", "origin must be the page's origin string")
      }
      return checkFrame(url, origin === undefined ? {} : { origin })
    },
  },

  "browser.ports": {
    kind: "read",
    destructive: false,
    wraps:
      "rove api ports --task-id, kept to the listeners whose GET / answers HTML: `{ports: [{port, url, command}]}`",
    async run(a, { api }) {
      return { ports: await pagePorts(api, taskId(a)) }
    },
  },
}
