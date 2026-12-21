import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { resolveProductHomeDir } from "@sma1lboy/rove-daemon/daemon/infra/product-paths.ts"
import { BridgeError } from "../../transport/protocol.ts"
import { optText, text } from "../args.ts"
import type { Args, OpTable } from "../types.ts"

export interface PairedComputer {
  readonly server: string
  readonly code: string
  readonly token: string
  readonly name?: string
}

const MAX_COMPUTERS = 64

const same = (a: Pick<PairedComputer, "server" | "code">, b: Pick<PairedComputer, "server" | "code">): boolean =>
  a.server === b.server && a.code === b.code

function isComputer(v: unknown): v is PairedComputer {
  if (!v || typeof v !== "object") return false
  const c = v as Record<string, unknown>
  return (
    typeof c.server === "string" &&
    typeof c.code === "string" &&
    typeof c.token === "string" &&
    (c.name === undefined || typeof c.name === "string")
  )
}

function read(path: string): PairedComputer[] {
  try {
    const raw: unknown = JSON.parse(readFileSync(path, "utf8"))
    return Array.isArray(raw) ? raw.filter(isComputer) : []
  } catch {
    return []
  }
}

function write(path: string, computers: readonly PairedComputer[]): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, `${JSON.stringify(computers, null, 2)}\n`, { mode: 0o600 })
  chmodSync(tmp, 0o600)
  renameSync(tmp, path)
}

function server(args: Args): string {
  const raw = text(args, "server", 300)
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new BridgeError("BAD_ARGS", "server must be a URL")
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new BridgeError("BAD_ARGS", "server must be an http or https URL")
  }
  return url.origin
}

export function createComputerOps(path: () => string): OpTable {
  return {
    "computers.list": {
      kind: "read",
      destructive: false,
      wraps: "bridge/computers.json: the other computers this one was paired with, with the credential each one issued",
      async run() {
        return { computers: read(path()) }
      },
    },
    "computers.remember": {
      kind: "write",
      destructive: false,
      wraps: "adds or replaces one paired computer in bridge/computers.json",
      async run(args) {
        const name = optText(args, "name", 200)
        const next: PairedComputer = {
          server: server(args),
          code: text(args, "code", 200),
          token: text(args, "token", 2000),
          ...(name ? { name } : {}),
        }
        const computers = [...read(path()).filter((c) => !same(c, next)), next].slice(-MAX_COMPUTERS)
        write(path(), computers)
        return { computers }
      },
    },
    "computers.forget": {
      kind: "write",
      destructive: true,
      wraps: "removes one paired computer from bridge/computers.json",
      async run(args) {
        const gone = { server: server(args), code: text(args, "code", 200) }
        const computers = read(path()).filter((c) => !same(c, gone))
        write(path(), computers)
        return { computers }
      },
    },
  }
}

export const computerOps = createComputerOps(() => join(resolveProductHomeDir(), ".rove", "bridge", "computers.json"))
