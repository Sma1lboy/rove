import { readdirSync, readlinkSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { enter, enterFolder } from "@sma1lboy/rove-daemon/daemon/infra/held-folder.ts"
import type { ExecHost } from "../../exec/exec-host.ts"
import { ApiError } from "../../lib/pure/api-error.ts"
import type { SearchFile } from "../../lib/pure/files/text-search-result.ts"
import { ENTER_FOLDER, realOn } from "../file-on.ts"
import { type PreviewData, unifiedDiffFiles } from "../preview-core.ts"
import { readInside } from "./read-inside.ts"

const READ_MAX_BYTES = 64 * 1024 * 1024
const AT_ONCE = 8
const FOLDERS_PER_CALL = 200
const FOLDER_MARK = "\u0001"

async function each<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const done: R[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      done[i] = await work(items[i] as T)
    }
  }
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, worker))
  return done
}

async function linesInside(exec: ExecHost, root: string, path: string): Promise<string[] | null> {
  try {
    const { size, bytes } = await readInside(exec, root, path, path, { wholeUpTo: READ_MAX_BYTES })
    if (size > READ_MAX_BYTES) return null
    return bytes.toString("utf8").replace(/\r\n/g, "\n").split("\n")
  } catch {
    return null
  }
}

export async function hitsInside(
  exec: ExecHost,
  root: string,
  dir: string,
  files: readonly SearchFile[],
): Promise<SearchFile[]> {
  const checked = await each(files, async (file) => {
    const lines = await linesInside(exec, root, join(dir, file.path))
    const real = lines && file.hits.every((hit) => lines[hit.line - 1]?.includes(hit.text.replace(/^…|…$/g, "")))
    return real ? file : null
  })
  return checked.filter((file) => file !== null)
}

const normal = (names: readonly string[]) => new Set(names.map((name) => name.normalize()))

async function namesInside(
  exec: ExecHost,
  root: string,
  dir: string,
  folders: readonly string[],
): Promise<Map<string, ReadonlySet<string>>> {
  const found = new Map<string, ReadonlySet<string>>()
  if (!exec.isRemote) {
    for (const folder of folders) {
      try {
        const held = enterFolder(root, join(dir, folder))
        try {
          found.set(folder, normal(readdirSync(held.at)))
        } finally {
          held.close()
        }
      } catch {}
    }
    return found
  }
  for (let i = 0; i < folders.length; i += FOLDERS_PER_CALL) {
    const asked = folders.slice(i, i + FOLDERS_PER_CALL)
    const script = `root=$1; base=$2; shift 2; for one; do (dir=$base/$one; ${ENTER_FOLDER}; printf '${FOLDER_MARK}%s\\n' "$one"; ls -1A); done; exit 0`
    const { stdout } = await exec.run(["sh", "-c", script, "sh", root, dir, ...asked])
    for (const part of stdout.split(FOLDER_MARK).slice(1)) {
      const [folder = "", ...names] = part.split("\n")
      found.set(folder, normal(names))
    }
  }
  return found
}

export async function filesInside(
  exec: ExecHost,
  root: string,
  dir: string,
  files: readonly string[],
): Promise<string[]> {
  const split = files.map((file) => {
    const path = file.replace(/\/$/, "")
    return { file, folder: dirname(path), name: path.slice(path.lastIndexOf("/") + 1) }
  })
  const names = await namesInside(exec, root, dir, [...new Set(split.map(({ folder }) => folder))])
  return split.filter(({ folder, name }) => names.get(folder)?.has(name.normalize())).map(({ file }) => file)
}

async function linkInside(exec: ExecHost, root: string, path: string): Promise<string[] | null> {
  if (exec.isRemote) {
    const script = `root=$1; dir=$2; ${ENTER_FOLDER}; readlink "./$3"`
    const { exitCode, stdout } = await exec.run(["sh", "-c", script, "sh", root, dirname(path), basename(path)])
    return exitCode === 0 ? stdout.replace(/\n$/, "").split("\n") : null
  }
  try {
    const entry = enter(root, path)
    try {
      return readlinkSync(entry.at).split("\n")
    } finally {
      entry.close()
    }
  } catch {
    return null
  }
}

async function diffInside(exec: ExecHost, root: string, text: string): Promise<boolean> {
  const same = await each(unifiedDiffFiles(text), async ({ path, text: patch }) => {
    const hunks = patch.search(/^@@/m)
    const head = hunks < 0 ? patch : patch.slice(0, hunks)
    if (/^deleted file mode /m.test(head)) return true
    const mode = /^(?:index \S+|new file mode|new mode) (120000|160000)$/m.exec(head)?.[1]
    if (hunks < 0 || mode === "160000") return (await filesInside(exec, root, root, [path])).length > 0
    let lines = mode === "120000" ? await linkInside(exec, root, join(root, path)) : undefined
    let at = 0
    for (const line of patch.slice(hunks).split("\n")) {
      const start = /^@@ -\S+ \+(\d+)/.exec(line)
      if (start) at = Number(start[1]) - 1
      else if (line.startsWith("+") || line.startsWith(" ")) {
        if (lines === undefined) lines = await linesInside(exec, root, join(root, path))
        if (lines?.[at++]?.replace(/\r$/, "") !== line.slice(1).replace(/\r$/, "")) return false
      }
    }
    return true
  })
  return same.every(Boolean)
}

async function previewHolds(
  exec: ExecHost,
  root: string,
  path: string,
  data: PreviewData,
  fromDisk: boolean,
): Promise<boolean> {
  if (data.kind === "diff") return !fromDisk || diffInside(exec, root, data.text)
  if (data.kind !== "code") return true
  const lines = await linesInside(exec, root, path)
  return lines?.join("\n") === data.text.replace(/\r\n/g, "\n")
}

export async function previewInside<T extends PreviewData>(
  worktree: { readonly exec: ExecHost; readonly path: string },
  path: string,
  fromDisk: (data: T) => boolean,
  load: () => Promise<T>,
): Promise<T> {
  const { exec } = worktree
  const root = (await realOn(exec, worktree.path)) ?? worktree.path
  for (let tries = 0; tries < 3; tries++) {
    const data = await load()
    if (!(await previewHolds(exec, root, path, data, fromDisk(data)))) continue
    if (!("sizeBytes" in data) || data.sizeBytes == null) return data
    const size = await readInside(exec, root, path, path, { offset: 0, length: 0 }).then(
      (part) => part.size,
      () => null,
    )
    return { ...data, sizeBytes: size }
  }
  throw new ApiError(`${path} changed while it was read, or is too large to check`, "NOT_READABLE")
}
