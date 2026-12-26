export function isWebKit(ua = globalThis.navigator?.userAgent ?? ""): boolean {
  return /AppleWebKit\//.test(ua) && !/Chrome\/|Chromium\//.test(ua)
}

const webkitCrashesDrawingOffTheMainThread = isWebKit() && /Linux/.test(globalThis.navigator?.platform ?? "")

export const CANVAS_2D: CanvasRenderingContext2DSettings = webkitCrashesDrawingOffTheMainThread
  ? { willReadFrequently: true }
  : {}
