import { expect, test } from "bun:test"
import type { TaskRow } from "rove-bridge/protocol"
import { localImageRead } from "../src/transcript/chat-images.tsx"
import { ImageLoader } from "../src/transcript/transcript-image-store.ts"

const tasks = [{ id: "t1", repo: "/r", workspace: "/r/.wt/a" }] as unknown as TaskRow[]

test("a local image is read through the op that already guards its folder, or not at all", () => {
  expect(localImageRead("/r/.wt/a/out/shot.png", tasks, "t1")).toEqual({
    op: "file.read",
    args: { taskId: "t1", path: "out/shot.png" },
  })
  expect(localImageRead("/Users/me/.rove/attachments/attach-1.jpg", tasks)).toEqual({
    op: "attachment.get",
    args: { path: "/Users/me/.rove/attachments/attach-1.jpg" },
  })
  expect(localImageRead("/tmp/shot.png", tasks, "t1")).toBeNull()
  expect(localImageRead("/r/.wt/a/notes.md", tasks, "t1")).toBeNull()
})

test("the image loader asks for a worktree image with the read it was mounted with", async () => {
  const asked: unknown[] = []
  const loader = new ImageLoader(
    {
      request: <T>(op: string, args?: Record<string, unknown>) => {
        asked.push([op, args])
        return Promise.resolve({ base64: "AA==" } as T)
      },
    },
    { measure: () => ({ distance: 0, center: 0 }), createUrl: (_b, type) => `blob:${type}` },
  )
  loader.mount("/r/.wt/a/d.svg", () => null, { op: "file.read", args: { taskId: "t1", path: "d.svg" } })
  await new Promise((r) => setTimeout(r, 0))
  expect(asked).toEqual([["file.read", { taskId: "t1", path: "d.svg" }]])
  expect(loader.snapshot("/r/.wt/a/d.svg")).toEqual({ kind: "ready", url: "blob:image/svg+xml" })
})
