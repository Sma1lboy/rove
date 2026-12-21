import { closeSync, openSync, readSync } from "node:fs"
import { basename } from "node:path"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { machineDaemonSocket } from "@sma1lboy/rove-core/machines/forward.ts"
import type { MachineEntry } from "@sma1lboy/rove-core/machines/registry.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"

const PART_BYTES = 1024 * 1024

export async function sendFileToMachine(entry: MachineEntry, localPath: string): Promise<string> {
  const socket = await machineDaemonSocket(entry)
  if (!socket) throw new Error(`machine ${entry.alias} cannot be reached`)
  const client = new RoveDaemonClient(socket)
  const fd = openSync(localPath, "r")
  try {
    const part = Buffer.alloc(PART_BYTES)
    let path = ""
    for (let offset = 0; ; ) {
      const read = readSync(fd, part, 0, PART_BYTES, offset)
      if (read === 0 && offset > 0) return path
      const res = await client.request<{ path: string }>("attachment.append", {
        name: basename(localPath),
        offset,
        data: part.subarray(0, read).toString("base64"),
      })
      path = res.path
      offset += read
      if (read < PART_BYTES) return path
    }
  } catch (err) {
    if (/unknown daemon request/.test(errorMessage(err))) {
      throw new Error(`Rove on ${entry.alias} is too old to receive files: run rove machine update ${entry.alias}`)
    }
    throw err
  } finally {
    closeSync(fd)
    client.close()
  }
}
