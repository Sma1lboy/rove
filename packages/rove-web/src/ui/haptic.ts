export type HapticKind = "light" | "medium" | "success" | "warning"

export function haptic(kind: HapticKind = "light"): void {
  ;(
    globalThis as typeof globalThis & {
      webkit?: { messageHandlers?: { haptic?: { postMessage(kind: HapticKind): void } } }
    }
  ).webkit?.messageHandlers?.haptic?.postMessage(kind)
}
