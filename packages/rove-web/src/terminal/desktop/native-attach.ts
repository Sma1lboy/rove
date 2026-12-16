import { t } from "../../i18n/index.ts"

export interface NativeAttachFile {
  readonly name: string
  readonly mime: string
  readonly data: string
}

export interface NativeAttachLabels {
  readonly title: string
  readonly photos: string
  readonly camera: string
  readonly files: string
  readonly allowPhotos: string
  readonly openSettings: string
  readonly selectMore: string
  readonly noCamera: string
  readonly addCount: string
  readonly close: string
}

interface NativeAttachChannel {
  postMessage(payload: { readonly id: string; readonly labels: NativeAttachLabels }): void
}

interface PendingRequest {
  readonly onFiles: (files: File[]) => void
  readonly onError?: (message: string) => void
}

interface NativeAttachReceiver {
  deliver(id: string, items: readonly NativeAttachFile[]): void
  fail(id: string, message: string): void
  cancel(id: string): void
}

const pending = new Map<string, PendingRequest>()
let nextRequest = 0

function channel(): NativeAttachChannel | undefined {
  const webkit = Reflect.get(globalThis, "webkit") as { messageHandlers?: { attach?: NativeAttachChannel } } | undefined
  const handler = webkit?.messageHandlers?.attach
  return typeof handler?.postMessage === "function" ? handler : undefined
}

export function hasNativeAttach(): boolean {
  return channel() !== undefined
}

export function decodeNativeFiles(items: readonly NativeAttachFile[]): File[] {
  return items.map((item) => {
    const binary = atob(item.data)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return new File([bytes], item.name, { type: item.mime })
  })
}

function installReceiver(): void {
  const receiver: NativeAttachReceiver = {
    deliver(id, items) {
      const req = pending.get(id)
      pending.delete(id)
      if (!req || items.length === 0) return
      try {
        req.onFiles(decodeNativeFiles(items))
      } catch (err) {
        req.onError?.(err instanceof Error ? err.message : String(err))
      }
    },
    fail(id, message) {
      const req = pending.get(id)
      pending.delete(id)
      req?.onError?.(message)
    },
    cancel(id) {
      pending.delete(id)
    },
  }
  Reflect.set(globalThis, "__roveAttach", receiver)
}

export function attachLabels(): NativeAttachLabels {
  return {
    title: t("layout.attachSheetTitle"),
    photos: t("layout.attachPhotos"),
    camera: t("layout.attachCamera"),
    files: t("layout.attachFiles"),
    allowPhotos: t("layout.attachAllowPhotos"),
    openSettings: t("layout.attachOpenSettings"),
    selectMore: t("layout.attachSelectMore"),
    noCamera: t("layout.attachNoCamera"),
    addCount: t("layout.attachAddCount"),
    close: t("dialog.close"),
  }
}

export function requestNativeAttach(onFiles: (files: File[]) => void, onError?: (message: string) => void): boolean {
  const handler = channel()
  if (!handler) return false
  installReceiver()
  const id = `attach-${++nextRequest}`
  pending.set(id, { onFiles, onError })
  handler.postMessage({ id, labels: attachLabels() })
  return true
}
