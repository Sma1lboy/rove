import { closeSync, fsyncSync, lstatSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import type { SpaceJson } from "@sma1lboy/rove-mod-sdk/contract"
import { isMissing } from "../infra/real-file.ts"

export interface KeptRow {
  readonly key: string
  readonly value: SpaceJson
}

function syncFolder(dir: string): void {
  try {
    const fd = openSync(dir, "r")
    fsyncSync(fd)
    closeSync(fd)
  } catch {}
}

export class SharedMark {
  private readonly path: string

  constructor(dir: string) {
    this.path = join(dir, "shared.json")
  }

  get set(): boolean {
    try {
      lstatSync(this.path)
      return true
    } catch (err) {
      return !isMissing(err)
    }
  }

  put(rows: readonly KeptRow[], at: number): void {
    const next = `${this.path}.next`
    const fd = openSync(next, "w", 0o600)
    try {
      writeFileSync(fd, JSON.stringify({ at, rows }))
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    renameSync(next, this.path)
    syncFolder(dirname(this.path))
  }

  before(): readonly KeptRow[] | null {
    try {
      const { rows } = JSON.parse(readFileSync(this.path, "utf8")) as { rows?: unknown }
      const good = Array.isArray(rows) && rows.every((row) => typeof row?.key === "string" && row.value !== undefined)
      return good ? (rows as KeptRow[]) : null
    } catch {
      return null
    }
  }

  remove(): void {
    rmSync(this.path)
    syncFolder(dirname(this.path))
  }
}
