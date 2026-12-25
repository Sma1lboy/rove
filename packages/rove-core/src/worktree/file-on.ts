import { realpath, stat } from "node:fs/promises"
import { basename, dirname, join } from "node:path"
import { isMissing, realFile } from "@sma1lboy/rove-daemon/daemon/infra/real-file.ts"
import type { ExecHost } from "../exec/exec-host.ts"
import { ApiError } from "../lib/pure/api-error.ts"

const READ_PART = [
  "f=$1",
  '[ -e "$f" ] || exit 3',
  '[ -f "$f" ] || exit 4',
  '[ -r "$f" ] || exit 5',
  's=$(stat -L -c "%s %.Y %i" "$f" 2>/dev/null) || s=$(stat -L -f "%z %Fm %i" "$f") || exit 6',
  'echo "$s"',
  '[ -n "$4" ] && [ "${s%% *}" -gt "$4" ] && exit 0',
  'tail -c "+$2" < "$f" | head -c "$3" | base64',
].join("; ")

export async function realOn(exec: ExecHost, path: string): Promise<string | null> {
  if (exec.isRemote) {
    const { exitCode, stdout } = await exec.run(["realpath", path])
    if (exitCode === 1) return null
    if (exitCode !== 0) throw new Error(`cannot resolve ${path}`)
    return stdout.replace(/\r?\n$/, "")
  }
  try {
    const real = realFile(path)
    if (real.found !== "file") return null
    if ((await stat(real.path)).isDirectory()) return await realpath(real.path)
    return join(await realpath(dirname(real.path)), basename(real.path))
  } catch (err) {
    if (isMissing(err)) return null
    throw err
  }
}

export const localVersion = (stat: { readonly mtimeMs: number; readonly size: number }): string =>
  `${Math.round(stat.mtimeMs)}-${stat.size}`

export interface FarPart {
  readonly size: number
  readonly version: string
  readonly bytes: Buffer
}

export async function readPartOver(
  exec: ExecHost,
  path: string,
  named: string,
  range: { readonly offset: number; readonly length: number } | { readonly wholeUpTo: number },
): Promise<FarPart> {
  const { offset, length } = "wholeUpTo" in range ? { offset: 0, length: range.wholeUpTo } : range
  const limit = "wholeUpTo" in range ? String(range.wholeUpTo) : ""
  const argv = ["sh", "-c", READ_PART, "sh", path, String(offset + 1), String(Math.max(1, length)), limit]
  const { exitCode, stdout, stderr } = await exec.run(argv)
  if (exitCode === 3) throw new ApiError(`${named} does not exist`, "NOT_FOUND")
  if (exitCode === 4) throw new ApiError(`${named} is not a regular file`, "NOT_PREVIEWABLE")
  const [head = "", ...body] = stdout.split("\n")
  const stamp = /^(\d+) (\S+ \d+)$/.exec(head)
  if (exitCode !== 0 || !stamp) {
    const why = exitCode === 5 ? "" : `: ${stderr.trim() || "the computer it is on did not answer"}`
    throw new ApiError(`${named} cannot be read${why}`, "NOT_READABLE")
  }
  const size = Number(stamp[1])
  const version = `${String(stamp[2]).replace(" ", "-")}-${size}`
  if (limit && size > length) return { size, version, bytes: Buffer.alloc(0) }
  const want = Math.max(0, Math.min(length, size - offset))
  const bytes = Buffer.from(body.join(""), "base64").subarray(0, want)
  if (bytes.length < want) throw new ApiError(`${named} changed while it was read`, "NOT_READABLE")
  return { size, version, bytes }
}
