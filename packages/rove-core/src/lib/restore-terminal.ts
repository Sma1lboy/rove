const RESTORE_TIMEOUT_MS = 2000

export type RestorableRenderer = { destroy(): void; readonly closed?: Promise<unknown> }

export async function restoreTerminal(renderer: RestorableRenderer | null | undefined): Promise<void> {
  if (!renderer) return
  try {
    renderer.destroy()
    if (!renderer.closed) return
    await Promise.race([renderer.closed, new Promise((resolve) => setTimeout(resolve, RESTORE_TIMEOUT_MS))])
  } catch (err) {
    // silent-catch-ok: the caller is leaving the TUI; no screen for a toast.
    console.error("Rove: terminal restore failed:", err)
  }
}
