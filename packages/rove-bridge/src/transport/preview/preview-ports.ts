import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { BridgeError } from "../protocol.ts"

export interface PortRange {
  readonly first: number
  readonly last: number
}

export const PREVIEW_PORT_RANGE: PortRange = { first: 27_800, last: 28_799 }

type Pair = readonly [listen: number, dev: number]

const isPlace = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) > 0
const isPort = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0 && n <= 65_535

export class PreviewPorts {
  private pairs: readonly Pair[] = []

  constructor(
    private readonly path?: string,
    private readonly range: PortRange = PREVIEW_PORT_RANGE,
  ) {}

  *candidates(dev: number): Generator<number> {
    this.load()
    for (const [listen, owner] of this.pairs.toReversed()) if (owner === dev) yield listen
    for (let listen = this.range.first; listen <= this.range.last; listen++) {
      this.load()
      if (!this.pairs.some(([taken]) => taken === listen)) yield listen
    }
    throw new BridgeError("PREVIEW_PORTS_FULL", `ports ${this.range.first}-${this.range.last} are all taken`)
  }

  keep(listen: number, dev: number): void {
    this.load()
    if (this.pairs.findLast(([, owner]) => owner === dev)?.[0] === listen) return
    this.pairs = [...this.pairs.filter(([taken]) => taken !== listen), [listen, dev]]
    if (!this.path) return
    mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 })
    const tmp = `${this.path}.${process.pid}.tmp`
    writeFileSync(tmp, `${JSON.stringify(this.pairs)}\n`, { mode: 0o600 })
    chmodSync(tmp, 0o600)
    renameSync(tmp, this.path)
  }

  private load(): void {
    if (!this.path || !existsSync(this.path)) return
    try {
      const raw: unknown = JSON.parse(readFileSync(this.path, "utf8"))
      if (Array.isArray(raw))
        this.pairs = raw.filter((p): p is Pair => Array.isArray(p) && p.length === 2 && isPort(p[0]) && isPlace(p[1]))
    } catch {}
  }
}
