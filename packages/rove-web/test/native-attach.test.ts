import { afterEach, expect, test } from "bun:test"
import { locale } from "../src/i18n/index.ts"
import { decodeNativeFiles, hasNativeAttach, requestNativeAttach } from "../src/terminal/desktop/native-attach.ts"

const savedWebkit = Reflect.get(globalThis, "webkit")
const savedLocale = locale.get()

afterEach(() => {
  if (savedWebkit === undefined) Reflect.deleteProperty(globalThis, "webkit")
  else Reflect.set(globalThis, "webkit", savedWebkit)
  Reflect.deleteProperty(globalThis, "__roveAttach")
  locale.set(savedLocale)
})

test("native attach bridge posts localized labels and decodes delivered base64 files", async () => {
  expect(hasNativeAttach()).toBe(false)
  const posted: Array<{ id: string; labels: Record<string, string> }> = []
  Reflect.set(globalThis, "webkit", {
    messageHandlers: {
      attach: {
        postMessage(payload: { id: string; labels: Record<string, string> }) {
          posted.push(payload)
        },
      },
    },
  })
  expect(hasNativeAttach()).toBe(true)

  locale.set("zh")
  let received: File[] = []
  let failed = ""
  expect(
    requestNativeAttach(
      (files) => {
        received = files
      },
      (message) => {
        failed = message
      },
    ),
  ).toBe(true)

  expect(posted).toHaveLength(1)
  expect(posted[0]?.labels.title).toBe("添加到会话")
  expect(posted[0]?.labels.photos).toBe("相册")
  expect(posted[0]?.labels.addCount).toBe("添加（{count}）")

  const receiver = Reflect.get(globalThis, "__roveAttach") as {
    deliver(id: string, items: { name: string; mime: string; data: string }[]): void
    fail(id: string, message: string): void
    cancel(id: string): void
  }
  receiver.deliver(posted[0]!.id, [{ name: "shot.png", mime: "image/png", data: btoa("hello") }])

  expect(failed).toBe("")
  expect(received).toHaveLength(1)
  expect(received[0]?.name).toBe("shot.png")
  expect(received[0]?.type).toBe("image/png")
  expect(await received[0]?.text()).toBe("hello")
})

test("native attach fail and cancel settle the pending request once", () => {
  const posted: Array<{ id: string }> = []
  Reflect.set(globalThis, "webkit", {
    messageHandlers: { attach: { postMessage: (p: { id: string }) => posted.push(p) } },
  })

  let error = ""
  let count = 0
  requestNativeAttach(
    () => {
      count += 1
    },
    (message) => {
      error = message
    },
  )
  const receiver = Reflect.get(globalThis, "__roveAttach") as {
    deliver(id: string, items: { name: string; mime: string; data: string }[]): void
    fail(id: string, message: string): void
    cancel(id: string): void
  }
  receiver.fail(posted[0]!.id, "no camera")
  receiver.deliver(posted[0]!.id, [{ name: "a.png", mime: "image/png", data: btoa("x") }])
  expect(error).toBe("no camera")
  expect(count).toBe(0)

  requestNativeAttach(() => {
    count += 1
  })
  receiver.cancel(posted[1]!.id)
  receiver.deliver(posted[1]!.id, [{ name: "b.png", mime: "image/png", data: btoa("y") }])
  expect(count).toBe(0)
})

test("decodeNativeFiles preserves binary bytes across base64", async () => {
  const files = decodeNativeFiles([{ name: "bin.dat", mime: "application/octet-stream", data: btoa("\x00\xffA") }])
  expect(Array.from(new Uint8Array(await files[0]!.arrayBuffer()))).toEqual([0, 255, 65])
})
