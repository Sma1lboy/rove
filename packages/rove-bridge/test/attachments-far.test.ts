import { describe, expect, test } from "bun:test"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type AttachmentDeps, attachmentOps } from "../src/ops/files/attachments.ts"
import type { BridgeApi } from "../src/ops/types.ts"
import { BridgeError } from "../src/transport/protocol.ts"

const FAR = "01M4756MVZKGC84R07M659BEJW"
const HERE = "01M4756MVZKGC84R07M659BEJX"
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])

function setup(reply: unknown = {}) {
  const dir = mkdtempSync(join(tmpdir(), "rove-attach-"))
  const path = join(dir, "a.png")
  writeFileSync(path, Buffer.concat([PNG, Buffer.from("the copy here")]))
  const verbs: unknown[] = []
  const api = {
    machineOf: (id: string) => (id === FAR ? "deck" : undefined),
    localTask: (id: string) => (id === HERE ? { id } : undefined),
    verb: async (name: string, argv: readonly string[]) => {
      verbs.push([name, argv])
      return reply
    },
    rpc: async () => {
      throw new BridgeError("TASK_NOT_FOUND", "no such task")
    },
  } as unknown as BridgeApi
  const op = attachmentOps({ attachmentsDir: () => dir } as unknown as AttachmentDeps)["attachment.get"]
  if (!op) throw new Error("no op")
  return { path, verbs, get: (taskId: string, at = path) => op.run({ taskId, path: at }, { api }) }
}

describe("attachment.get for a named session", () => {
  test("on another computer asks that computer, and never opens a file of the same path here", async () => {
    const { path, verbs, get } = setup({ base64: PNG.toString("base64") })
    expect(await get(FAR)).toEqual({ base64: PNG.toString("base64") })
    expect(verbs).toEqual([["worktree-file", [`--task-id=${FAR}`, `--path=${path}`]]])
  })

  test("refuses what is not a picture, by name or by content", async () => {
    const { get } = setup({ base64: Buffer.from("plain text").toString("base64") })
    await expect(get(FAR, "/there/notes.md")).rejects.toThrow("not an image")
    await expect(get(FAR)).rejects.toThrow("not a png image")
  })

  test("reads the attachments here for a session here, and nothing for one it does not know", async () => {
    const { verbs, get } = setup()
    expect(await get(HERE)).toMatchObject({ base64: expect.any(String) })
    await expect(get("01M4756MVZKGC84R07M659BEJZ")).rejects.toMatchObject({ code: "TASK_NOT_FOUND" })
    expect(verbs).toEqual([])
  })
})
