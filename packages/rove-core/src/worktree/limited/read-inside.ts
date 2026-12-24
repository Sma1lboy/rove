import { constants } from "node:fs"
import { open } from "node:fs/promises"
import { OutsideError, enter } from "@sma1lboy/rove-daemon/daemon/infra/held-folder.ts"
import { ApiError } from "../../lib/pure/api-error.ts"

export async function readInside(
  root: string,
  real: string,
  named: string,
  maxBytes: number,
): Promise<{ readonly size: number; readonly bytes: Buffer }> {
  const entry = enter(root, real, named)
  try {
    const file = await open(entry.at, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
    try {
      const stat = await file.stat()
      if (!stat.isFile()) throw new ApiError(`${named} is not a regular file`, "NOT_PREVIEWABLE")
      const { size } = stat
      if (size > maxBytes) return { size, bytes: Buffer.alloc(0) }
      const bytes = Buffer.allocUnsafe(size)
      let got = 0
      while (got < size) {
        const { bytesRead } = await file.read(bytes, got, size - got, got)
        if (bytesRead === 0) break
        got += bytesRead
      }
      return { size, bytes: bytes.subarray(0, got) }
    } finally {
      await file.close()
    }
  } catch (err) {
    throw reasonOf(err, named)
  } finally {
    entry.close()
  }
}

function reasonOf(err: unknown, named: string): unknown {
  const code = (err as NodeJS.ErrnoException).code
  if (code === "ENOENT" || code === "ENOTDIR") return new ApiError(`${named} does not exist`, "NOT_FOUND")
  if (code === "ELOOP") return new OutsideError(`${named} turned into a link while it was read`)
  if (code === "EACCES" || code === "EPERM") return new ApiError(`${named} cannot be read`, "NOT_READABLE")
  return err
}
