import { createHash } from "node:crypto"
import { constants, type Dirent, lstatSync, readdirSync, realpathSync } from "node:fs"
import { mkdir, open, realpath, rename, rm, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { SPACE_LIMITS } from "@sma1lboy/rove-mod-sdk/contract"
import { pathWithin } from "../../path-identity.ts"
import { OWNER_ONLY_DIR_MODE, OWNER_ONLY_FILE_MODE } from "../infra/owner-only.ts"
import { isMissing } from "../infra/real-file.ts"

const SERVED = /\.(?:html|css|m?js|png|jpe?g|gif|webp|svg|woff2?|ttf|otf)$/i
const SKIPPED = new Set(["node_modules"])
const MOST_ENTRIES = 2000
const DEEPEST = 8

export interface PageScan {
  readonly top: string
  readonly stamp: string
  readonly files: readonly string[]
  readonly problem?: string
  readonly unreadable?: true
}

const pageFile = (entry: Dirent): boolean => entry.isFile() && SERVED.test(entry.name)

export function scanPage(modRoot: string, dir: string): PageScan {
  let top = join(modRoot, dir)
  const refuse = (problem: string): PageScan => ({ top, stamp: problem, files: [], problem, unreadable: true })
  try {
    top = realpathSync(top)
    if (!pathWithin(realpathSync(modRoot), top)) return refuse(`${dir} is outside the mod`)
  } catch (err) {
    return isMissing(err)
      ? { top, stamp: "missing", files: [], problem: `there is no ${dir} folder` }
      : refuse(`${dir} cannot be read`)
  }
  const files: string[] = []
  const stamps: string[] = []
  let seen = 0
  let bytes = 0
  const walk = (at: string, depth: number): void => {
    for (const entry of readdirSync(join(top, at), { withFileTypes: true })) {
      if (++seen > MOST_ENTRIES) return
      if (entry.name.startsWith(".") || SKIPPED.has(entry.name)) continue
      const path = at ? `${at}/${entry.name}` : entry.name
      if (entry.isDirectory() && depth < DEEPEST) walk(path, depth + 1)
      if (!pageFile(entry)) continue
      const stat = lstatSync(join(top, path), { bigint: true })
      files.push(path)
      bytes += Number(stat.size)
      stamps.push(`${path}:${stat.mtimeNs}:${stat.size}:${stat.ino}`)
    }
  }
  try {
    walk("", 0)
  } catch {
    return refuse(`${dir} cannot be read`)
  }
  files.sort()
  const scan = { top, stamp: stamps.sort().join("\n"), files }
  if (seen > MOST_ENTRIES || files.length > SPACE_LIMITS.pageFiles)
    return { ...scan, problem: `${dir} has more than ${SPACE_LIMITS.pageFiles} page files`, unreadable: true }
  if (bytes > SPACE_LIMITS.pageBytes)
    return { ...scan, problem: `${dir} is larger than ${SPACE_LIMITS.pageBytes / 1024 / 1024} MB`, unreadable: true }
  return files.includes("index.html") ? scan : { ...scan, problem: `there is no ${dir}/index.html` }
}

export interface PageCopy {
  readonly hash: string
  readonly bytes: number
  readonly files: ReadonlyMap<string, Buffer>
}

async function readUnlinked(path: string): Promise<Buffer> {
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    return await file.readFile()
  } finally {
    await file.close()
  }
}

export async function readPage(scan: PageScan): Promise<PageCopy> {
  const hash = createHash("sha256")
  const files = new Map<string, Buffer>()
  let bytes = 0
  for (const path of scan.files) {
    const body = await readUnlinked(join(scan.top, path))
    bytes += body.length
    if (bytes > SPACE_LIMITS.pageBytes) throw new Error("the page grew too large while it was read")
    files.set(path, body)
    hash.update(`${path}\0${body.length}\0`).update(body)
  }
  return { hash: hash.digest("hex"), bytes, files }
}

export async function keepVersion(dir: string, page: PageCopy): Promise<void> {
  const next = `${dir}.next`
  await rm(next, { recursive: true, force: true })
  await mkdir(next, { recursive: true, mode: OWNER_ONLY_DIR_MODE })
  for (const [path, body] of page.files) {
    await mkdir(dirname(join(next, path)), { recursive: true, mode: OWNER_ONLY_DIR_MODE })
    await writeFile(join(next, path), body, { mode: OWNER_ONLY_FILE_MODE })
  }
  await rm(dir, { recursive: true, force: true })
  await rename(next, dir)
}

export const dropVersionFolder = (dir: string): Promise<void> => rm(dir, { recursive: true, force: true })

export async function putBack(files: ReadonlyMap<string, Buffer>, now: PageScan): Promise<void> {
  await mkdir(now.top, { recursive: true })
  const top = await realpath(now.top)
  for (const [path, body] of files) {
    const target = join(top, path)
    await mkdir(dirname(target), { recursive: true })
    const folder = await realpath(dirname(target))
    if (pathWithin(top, folder) === null) throw new Error(`${path} would be written outside the page's folder`)
    const next = `${target}.rove-next`
    await writeFile(next, body)
    await rename(next, target)
  }
  for (const path of now.files) if (!files.has(path)) await rm(join(top, path), { force: true })
}

export interface KeptVersion {
  readonly version: number
  readonly at: number
  readonly good: boolean
  readonly bytes: number
}

export function versionsToDrop(all: readonly KeptVersion[], now: number): number[] {
  const newest = [...all].sort((a, b) => b.version - a.version)
  const inUse = new Set([newest[0]?.version, newest.find((v) => v.good)?.version])
  const days = new Set<string>()
  const kept = newest.filter((v, i) => {
    const day = new Date(v.at).toDateString()
    const lastOfDay = !days.has(day)
    days.add(day)
    return i < SPACE_LIMITS.versionsKept || inUse.has(v.version) || (lastOfDay && now - v.at <= SPACE_LIMITS.historyMs)
  })
  let bytes = kept.reduce((sum, v) => sum + v.bytes, 0)
  const stay = new Set(kept.map((v) => v.version))
  for (const v of [...kept].reverse()) {
    if (bytes <= SPACE_LIMITS.versionsBytes) break
    if (inUse.has(v.version)) continue
    stay.delete(v.version)
    bytes -= v.bytes
  }
  return newest.flatMap((v) => (stay.has(v.version) ? [] : [v.version]))
}
