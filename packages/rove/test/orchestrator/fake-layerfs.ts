import { execFileSync } from "node:child_process"
import fs from "node:fs"
import type { Run } from "@sma1lboy/rove-core/orchestrator/workspace/layerfs.ts"
import { expect } from "vitest"

export function git(...args: string[]): string {
  return execFileSync("git", args, { encoding: "utf8", stdio: "pipe" })
}

export const BIN = "/opt/layerfs/target/debug/layerfs"
const LAYERFS_NAME = /^[a-z0-9](?:[a-z0-9_.-]{0,61}[a-z0-9])?$/

export function refuse(error: string, message: string): never {
  throw new Error(JSON.stringify({ error, message }))
}

export class FakeLayerfs {
  readonly calls: string[] = []
  readonly busy = new Set<string>()
  readonly stopped = new Set<string>()
  readonly mounts = new Map<string, { branch: string; dir: string; dirty: boolean }>()
  readonly forks: string[][] = []
  readonly holds = new Map<string, Promise<void>>()
  stores = new Set<string>()
  imported: string | undefined
  private commits = 0
  private heads = new Map<string, string>()
  private history = new Map<string, string[]>()

  constructor(private readonly box: string) {}

  run: Run = async (file, args) => {
    if (file === "git") return git(...args)
    if (file !== BIN) throw new Error(`unexpected ${file}`)
    expect(args.slice(-3)).toEqual(["--caller", "rove", "--json"])
    await this.holds.get(args.slice(0, 2).join(" "))
    return JSON.stringify(this.call(args.slice(0, -3)))
  }

  beforeInit(): void {}

  private call([family, call, ...rest]: readonly string[]): unknown {
    this.calls.push(`${family} ${call}`)
    switch (`${family} ${call}`) {
      case "store get":
        return this.stores.has(rest[0] as string) ? {} : refuse("NotFound", "no Store")
      case "store create":
        this.stores.add(rest[0] as string)
        return { ok: true }
      case "project get":
        return this.imported ? { state: "ready" } : refuse("NotFound", "no project")
      case "project init":
        this.beforeInit()
        if (this.imported) return refuse("Exists", `project ${rest[0]} exists`)
        this.imported = rest[0]
        fs.cpSync(rest[1] as string, this.box, { recursive: true })
        return { commit: "c0" }
      case "branch fork":
        expect(rest[1]).toMatch(LAYERFS_NAME)
        this.forks.push([...rest])
        if (rest.includes("--at")) {
          const at = rest[rest.indexOf("--at") + 1] as string
          const past = this.history.get(rest[2] as string) ?? []
          if (!past.includes(at)) return refuse("NotFound", `${at} is not in the history of ${rest[2]}`)
          this.heads.set(rest[1] as string, at)
          this.history.set(rest[1] as string, past.slice(0, past.indexOf(at) + 1))
        }
        return { commit: "c0" }
      case "workspace mount": {
        const dir = rest[rest.indexOf("--path") + 1] as string
        const name = rest[rest.indexOf("--name") + 1] as string
        if (!LAYERFS_NAME.test(name))
          return refuse("InvalidInput", `workspace name \`${name}\` must be 1-63 lowercase letters`)
        const ws = `host:${name}`
        if (fs.readdirSync(dir).length > 0) return refuse("InvalidInput", `--path ${dir} is not empty`)
        fs.cpSync(this.tree(rest[1] as string), dir, { recursive: true })
        this.mounts.set(ws, { branch: rest[1] as string, dir, dirty: false })
        return { workspace: ws, path: dir }
      }
      case "workspace unmount": {
        const m = this.mounts.get(rest[0] as string)
        if (m && this.stopped.delete(rest[0] as string)) {
          fs.rmSync(m.dir, { recursive: true })
          fs.mkdirSync(m.dir)
          this.mounts.delete(rest[0] as string)
          return { ok: true }
        }
        if (!m) return refuse("NotFound", "no Workspace")
        if (this.busy.has(m.dir)) return refuse("Busy", "kernel reported the mount busy")
        if (m.dirty && !rest.includes("--discard")) return refuse("Dirty", "1 uncommitted change(s)")
        fs.rmSync(m.dir, { recursive: true })
        fs.mkdirSync(m.dir)
        this.mounts.delete(rest[0] as string)
        return { ok: true }
      }
      case "workspace commit": {
        const ws = rest[0] as string
        if (this.stopped.has(ws)) return refuse("NotFound", "the daemon of Sandbox host has stopped")
        const m = this.mounts.get(ws) as { branch: string; dir: string; dirty: boolean }
        const head = this.heads.get(m.branch)
        if (!m.dirty && head) return { commit: head, unchanged: true }
        m.dirty = false
        this.heads.set(m.branch, `c${++this.commits}`)
        this.history.set(m.branch, [...(this.history.get(m.branch) ?? []), `c${this.commits}`])
        fs.cpSync(m.dir, this.tree(m.branch), { recursive: true })
        return { commit: this.heads.get(m.branch) }
      }
      case "workspace status": {
        const m = this.mounts.get(rest[0] as string)
        if (!m || this.stopped.has(rest[0] as string))
          return refuse("NotFound", "the daemon of Sandbox host has stopped")
        return { changes: m.dirty ? [{ path: "/a.txt", change: "modified" }] : [] }
      }
      default:
        throw new Error(`unexpected layerfs ${family} ${call}`)
    }
  }

  crash(): void {
    for (const ws of this.mounts.keys()) this.stopped.add(ws)
  }

  reboot(): void {
    for (const m of this.mounts.values()) {
      fs.rmSync(m.dir, { recursive: true })
      fs.mkdirSync(m.dir)
    }
    this.mounts.clear()
  }

  private tree(branch: string): string {
    const head = this.heads.get(branch)
    return head ? `${this.box}-${head}` : this.box
  }

  dirty(): void {
    for (const m of this.mounts.values()) m.dirty = true
  }
}
