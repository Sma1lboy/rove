import { expect, test } from "bun:test"
import { type ReactElement, useContext } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow } from "rove-bridge/protocol"
import { BridgeRequestError } from "../src/bridge.ts"
import { fileHome, fileReader, useFileReader } from "../src/browser/file-home.ts"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"
import { noticeForAttachError } from "../src/terminal/term-wire.ts"
import { localImageRead } from "../src/transcript/chat-images.tsx"
import { ImagesContext } from "../src/transcript/markdown-view.tsx"
import { EntryView } from "../src/transcript/transcript-entry-view.tsx"
import { attachmentRead, imageKey, imageLoaderFor } from "../src/transcript/transcript-image-store.ts"
import { ImageRef } from "../src/transcript/transcript-image.tsx"
import { TaskTitlesFrom } from "../src/transcript/transcript-parts.tsx"

const here = { id: "HERE", label: "Here", repo: "/r/app" } as unknown as TaskRow
const far = { id: "FAR", label: "Far", repo: "/r/app", machine: { id: "m1", label: "deck" } } as unknown as TaskRow
const farRoot = { ...far, id: "ROOT", repo: "/r/lib" } as TaskRow

const model = (remote: readonly TaskRow[], archived: readonly TaskRow[] = []) =>
  ({
    tasks: createStore({ tasks: [here], gates: [], attention: [], archived }),
    remote: createStore(remote),
    tabs: createStore({}),
    selection: createStore({ taskId: "FAR", tabId: null }),
    client: {},
    select: () => {},
  }) as unknown as AppModel

test("a session on another computer never borrows a session here that has the same folder", () => {
  expect(fileHome("/r/app/out.png", [here], "FAR")).toBeNull()
  expect(localImageRead("/r/app/out.png", [here], "FAR")).toBeNull()
  expect(fileReader("FAR", "/r/app/a.md", [here])).toEqual({ taskId: "FAR", path: "/r/app/a.md" })
})

test("a path is only looked up among sessions on the same computer", () => {
  expect(fileHome("/r/lib/a.md", [here, farRoot], "HERE")).toBeNull()
  expect(fileHome("/r/lib/a.md", [here, farRoot])).toBeNull()
  expect(fileHome("/r/lib/a.md", [here, far, farRoot], "FAR")?.task.id).toBe("ROOT")
})

function Drawn({ href }: { href: string }) {
  const image = useContext(ImagesContext)?.(href, null) as ReactElement<{ source?: unknown; read?: unknown }> | null
  return JSON.stringify(image?.props.source ?? image?.props.read ?? null)
}

const drawn = (remote: readonly TaskRow[], href: string, archived: readonly TaskRow[] = []) =>
  JSON.parse(
    renderToStaticMarkup(
      <TaskTitlesFrom model={model(remote, archived)} taskId={archived[0]?.id ?? "FAR"}>
        <Drawn href={href} />
      </TaskTitlesFrom>,
    ).replaceAll("&quot;", '"'),
  )

test("pictures and recordings in the chat of a session on another computer are read from that computer", () => {
  expect(drawn([far], "rove://file/r/app/out.png")).toEqual({
    op: "file.read",
    args: { taskId: "FAR", path: "out.png" },
  })
  expect(drawn([far], "rove://file/r/app/run.mp4")).toEqual({ taskId: "FAR", path: "run.mp4" })
  expect(drawn([], "rove://file/r/app/run.mp4")).toEqual({ taskId: "FAR", path: "/r/app/run.mp4" })
})

test("a file tab of a session on another computer reads that computer", () => {
  function Tab({ remote }: { remote: readonly TaskRow[] }) {
    return JSON.stringify(useFileReader(model(remote), "FAR", "/r/app/a.md"))
  }
  const read = (remote: readonly TaskRow[]) =>
    JSON.parse(renderToStaticMarkup(<Tab remote={remote} />).replaceAll("&quot;", '"'))
  expect(read([far])).toEqual({ taskId: "FAR", path: "a.md" })
  expect(read([])).toEqual({ taskId: "FAR", path: "/r/app/a.md" })
})

test("a picture already shown for a session here does not stand in for the same path on another computer", async () => {
  const shown = {
    ...model([far]),
    client: { request: () => Promise.resolve({ base64: "AA==" }) },
  } as unknown as AppModel
  const path = "/r/app/out.png"
  const read = (task: TaskRow) => localImageRead(path, [here, far], task.id) ?? undefined
  imageLoaderFor(shown.client).mount(imageKey(path, read(here)), () => null, read(here))
  await Bun.sleep(0)
  const state = (task: TaskRow) => renderToStaticMarkup(<ImageRef model={shown} path={path} read={read(task)} inline />)
  expect(state(here)).toContain('data-image-state="ready"')
  expect(state(far)).toContain('data-image-state="loading"')
})

test("a session here whose code is on another computer never borrows a folder here", () => {
  const away = { id: "AWAY", label: "Away", repo: "/r/app", workspace: "/links/AWAY", workspaceOn: "m1" } as TaskRow
  expect(fileReader("AWAY", "/r/app/a.md", [here, away])).toEqual({ taskId: "AWAY", path: "/r/app/a.md" })
  const fresh = { id: "AWAY", label: "Away", repo: "ssh://m1/r/app" } as TaskRow
  expect(fileReader("AWAY", "/r/app/a.md", [here, fresh])).toEqual({ taskId: "AWAY", path: "/r/app/a.md" })
  expect(fileReader("AWAY", "/links/AWAY/a.md", [here, away])).toEqual({ taskId: "AWAY", path: "a.md" })
})

test("an archived session still shows the pictures in its chat, from its own folder", () => {
  const old = { ...here, id: "OLD" } as TaskRow
  expect(drawn([], "rove://file/r/app/out.png", [old])).toEqual({
    op: "file.read",
    args: { taskId: "OLD", path: "out.png" },
  })
})

test("an attached picture names the session it belongs to, so its computer is asked", () => {
  const path = "/home/dev/.rove/attachments/attach-1.png"
  expect(attachmentRead(path, "FAR")).toEqual({ op: "attachment.get", args: { taskId: "FAR", path } })
  expect(imageKey(path, attachmentRead(path, "FAR"))).not.toBe(imageKey(path, attachmentRead(path, "HERE")))
  expect(drawn([far], `rove://file${path}`)).toEqual({ op: "attachment.get", args: { taskId: "FAR", path } })
})

test("a message's attached picture is asked for with its session, not taken from another one's", async () => {
  const path = "/home/dev/.rove/attachments/attach-2.png"
  const shown = {
    ...model([far]),
    client: { request: () => Promise.resolve({ base64: "AA==" }) },
  } as unknown as AppModel
  const kept = attachmentRead(path, "FAR")
  imageLoaderFor(shown.client).mount(imageKey(path, kept), () => null, kept)
  await Bun.sleep(0)
  const none = new Map()
  const drawnFor = (taskId: string) =>
    renderToStaticMarkup(
      <EntryView
        model={shown}
        taskId={taskId}
        entry={{ index: 1, role: "user", text: "look", at: "2026-12-23T10:00:00Z", tools: [], images: [path] } as never}
        failed={new Set()}
        declined={new Set()}
        outputs={none}
        toolImages={none}
        ended={none}
        live={false}
        tail={0}
        show={{}}
        flash={false}
        locale="en"
        acts={{ text: () => "" } as never}
      />,
    )
  expect(drawnFor("FAR")).toContain('data-image-state="ready"')
  expect(drawnFor("HERE")).toContain('data-image-state="loading"')
})

test("only a computer that is away is worth asking again by itself", () => {
  const failed = (code: string) => noticeForAttachError(new BridgeRequestError(code, "x"))
  expect(failed("MACHINE_UNREACHABLE")).toMatchObject({ kind: "failed", away: true })
  expect(failed("MACHINE_NO_ANSWER")).toMatchObject({ kind: "failed", away: true })
  expect(failed("MACHINE_VERSION_SKEW")).toMatchObject({ kind: "failed", away: false })
  expect(failed("INBOUND_DENIED")).toMatchObject({ kind: "failed", away: false })
})
