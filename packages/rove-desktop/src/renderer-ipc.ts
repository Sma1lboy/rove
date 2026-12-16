import { type IpcMainInvokeEvent, ipcMain } from "electron"

export interface AuthorizedRendererIpc {
  assertAllowed(event: IpcMainInvokeEvent): void
  handle<Args extends unknown[], R>(channel: string, fn: (...args: Args) => Promise<R> | R): void
  on<Args extends unknown[]>(channel: string, fn: (...args: Args) => void): void
}

export function createAuthorizedRendererIpc(
  allowedOrigin: () => string | null,
  unauthorizedMessage: string,
): AuthorizedRendererIpc {
  let cachedExpected = ""
  let cachedUrl = ""
  const assertAllowed = (event: IpcMainInvokeEvent): void => {
    const expected = allowedOrigin()
    const url = event.senderFrame?.url
    if (!expected || !url) throw new Error(unauthorizedMessage)
    if (expected === cachedExpected && url === cachedUrl) return
    let actual: string
    try {
      actual = new URL(url).origin
    } catch {
      throw new Error(unauthorizedMessage)
    }
    if (actual !== expected) throw new Error(unauthorizedMessage)
    cachedExpected = expected
    cachedUrl = url
  }
  const handle = <Args extends unknown[], R>(channel: string, fn: (...args: Args) => Promise<R> | R): void => {
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, (event, ...args) => {
      assertAllowed(event)
      return fn(...(args as Args))
    })
  }
  const on = <Args extends unknown[]>(channel: string, fn: (...args: Args) => void): void => {
    ipcMain.removeAllListeners(channel)
    ipcMain.on(channel, (event, ...args) => {
      try {
        assertAllowed(event as unknown as IpcMainInvokeEvent)
        fn(...(args as Args))
      } catch {}
    })
  }
  return { assertAllowed, handle, on }
}
