import { rename, unlink, writeFile } from "node:fs/promises"
import { type DaemonSocketState, probeDaemonSocket } from "../../client/daemon-process.ts"
import { isProcessAlive } from "../runtime/socket-guard.ts"
import { acquireLeaseDatabase, daemonHomeOwnerPath, readHomeOwnerClaim } from "./home-lease.ts"
import { OWNER_ONLY_FILE_MODE, ensureOwnerOnlyStateDir } from "./owner-only.ts"
import { processOfRecord } from "./process-record.ts"

const heldLeases = new Set<object>()

export async function acquireHomeClaim(options: {
  readonly homeDir: string
  readonly socketPath: string
  readonly probe?: (socketPath: string) => Promise<DaemonSocketState>
}): Promise<{ release(): Promise<void> }> {
  const { homeDir, socketPath, probe = probeDaemonSocket } = options
  await ensureOwnerOnlyStateDir(homeDir)
  const path = daemonHomeOwnerPath(homeDir)
  const database = await acquireLeaseDatabase(`${path}.lock`).catch((cause) => {
    throw new Error(
      `rove daemon: cannot acquire exclusive ownership of ${homeDir}; another daemon may be starting or running`,
      { cause },
    )
  })

  try {
    const claim = await readHomeOwnerClaim(homeDir)
    const incumbentSocket = claim?.socketPath ?? socketPath
    const incumbent = await probe(incumbentSocket)
    const ownerMayLive = claim !== null && isProcessAlive(claim.pid) && processOfRecord(claim.pid, path) !== "other"
    if (incumbent !== "absent" || ownerMayLive) {
      throw new Error(
        `rove daemon: ${homeDir} is already served by the daemon on ${incumbentSocket}${claim ? ` (pid ${claim.pid})` : ""}; stop that daemon or choose a different ROVE_HOME_DIR`,
      )
    }
    if (incumbentSocket !== socketPath && (await probe(socketPath)) !== "absent") {
      throw new Error(`rove daemon: another daemon is already serving ${socketPath}; refusing to replace it`)
    }
    const staging = `${path}.${process.pid}.tmp`
    await writeFile(staging, `${process.pid}:${socketPath}\n`, { encoding: "utf8", mode: OWNER_ONLY_FILE_MODE })
    await rename(staging, path)
  } catch (err) {
    database.close()
    throw err
  }

  heldLeases.add(database)
  let released: Promise<void> | undefined
  return {
    release() {
      released ??= (async () => {
        try {
          const claim = await readHomeOwnerClaim(homeDir)
          if (claim?.pid === process.pid && claim.socketPath === socketPath) await unlink(path)
        } finally {
          heldLeases.delete(database)
          database.close()
        }
      })()
      return released
    },
  }
}
