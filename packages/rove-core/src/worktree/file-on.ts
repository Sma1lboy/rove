import { realpath, stat } from "node:fs/promises"
import { basename, dirname, join, posix } from "node:path"
import { OutsideError } from "@sma1lboy/rove-daemon/daemon/infra/held-folder.ts"
import { isMissing, realFile } from "@sma1lboy/rove-daemon/daemon/infra/real-file.ts"
import type { ExecHost } from "../exec/exec-host.ts"
import { ApiError } from "../lib/pure/api-error.ts"

export const ENTER_FOLDER = [
  'cd -P "$dir" || exit 3',
  "d=.",
  'while :; do if { [ -e "$d/HEAD" ] || [ -L "$d/HEAD" ]; } && { [ -e "$d/commondir" ] || { [ -e "$d/objects" ] && [ -e "$d/refs" ]; }; }; then exit 7; fi',
  '[ "$d" -ef "$d/../.git" ] && exit 7',
  '[ "$d" -ef "$root" ] && break',
  '[ "$d" -ef "$d/.." ] && exit 7',
  '[ -e "$d/.." ] || exit 7',
  "d=$d/..; done",
].join("; ")

const statOpen = (gnu: string, bsd: string) => `stat -L -c "${gnu}" /dev/fd/3 2>/dev/null || stat -f "${bsd}" <&3`
const OPEN_INSIDE = [
  "root=$5; dir=$6; f=./$7",
  ENTER_FOLDER,
  '[ "$f" -ef ./.git ] && exit 7',
  '[ -L "$f" ] && exit 7',
  '[ -e "$f" ] || exit 3',
  '[ -f "$f" ] || exit 4',
  '[ -r "$f" ] || exit 5',
  'exec 3<"$f"',
  `opened=$(${statOpen("%d:%i", "%d:%i")}); named=$(stat -c "%d:%i" "$f" 2>/dev/null || stat -f "%d:%i" "$f")`,
  '[ -n "$opened" ] && [ "$opened" = "$named" ] || exit 7',
  `s=$(${statOpen("%s %.Y %i", "%z %Fm %i")}) || exit 6`,
  'echo "$s"',
  '[ -n "$4" ] && [ "${s%% *}" -gt "$4" ] && exit 0',
  'dd bs=65536 skip="$((($2 - 1) / 65536))" <&3 2>/dev/null | tail -c "+$((($2 - 1) % 65536 + 1))" | head -c "$3" | base64',
].join("; ")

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

export type FarRange = { readonly offset: number; readonly length: number } | { readonly wholeUpTo: number }

export async function readPartOver(
  exec: ExecHost,
  path: string,
  named: string,
  range: FarRange,
  root?: string,
): Promise<FarPart> {
  const { offset, length } = "wholeUpTo" in range ? { offset: 0, length: range.wholeUpTo } : range
  const limit = "wholeUpTo" in range ? String(range.wholeUpTo) : ""
  const script = root === undefined ? READ_PART : OPEN_INSIDE
  const from = root === undefined ? [] : [root, posix.dirname(path), posix.basename(path)]
  const argv = ["sh", "-c", script, "sh", path, String(offset + 1), String(Math.max(1, length)), limit, ...from]
  const { exitCode, stdout, stderr } = await exec.run(argv)
  if (exitCode === 3) throw new ApiError(`${named} does not exist`, "NOT_FOUND")
  if (exitCode === 7) throw new OutsideError(`${named} leads outside its folder`)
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
