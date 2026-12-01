export interface RefreshableRenderer {
  readonly screenMode: string
  requestRender(): void
}

export interface RepaintEventRenderer extends RefreshableRenderer {
  on(event: "resize" | "focus", listener: () => void): unknown
  off(event: "resize" | "focus", listener: () => void): unknown
}

const ANSI_HOME = "\x1b[H"
const ANSI_ERASE_SCREEN = "\x1b[2J"

export function needsScreenSelfHeal(platform: NodeJS.Platform): boolean {
  return platform === "win32"
}

export function requestFullRepaint(renderer: RefreshableRenderer): boolean {
  if (renderer.screenMode !== "alternate-screen") return false
  const internals = renderer as unknown as { forceFullRepaintRequested: boolean }
  internals.forceFullRepaintRequested = true
  renderer.requestRender()
  return true
}

export function writeThroughRenderer(
  renderer: RefreshableRenderer | null | undefined,
  chunk: string,
  fallback: Pick<NodeJS.WriteStream, "write"> = process.stdout,
): void {
  const writeOut = (renderer as unknown as { writeOut?: (chunk: string) => unknown } | null | undefined)?.writeOut
  try {
    if (typeof writeOut === "function") writeOut.call(renderer, chunk)
    else fallback.write(chunk)
  } catch {}
}

export function redrawScreen(renderer: RefreshableRenderer): boolean {
  if (renderer.screenMode !== "alternate-screen") return false
  writeThroughRenderer(renderer, ANSI_HOME + ANSI_ERASE_SCREEN)
  return requestFullRepaint(renderer)
}

export function installScreenSelfHeal(opts: {
  renderer: RepaintEventRenderer
  platform?: NodeJS.Platform
}): () => void {
  const platform = opts.platform ?? process.platform
  if (!needsScreenSelfHeal(platform)) return () => {}
  const { renderer } = opts
  const repaint = (): void => {
    requestFullRepaint(renderer)
  }
  renderer.on("resize", repaint)
  renderer.on("focus", repaint)
  return () => {
    renderer.off("resize", repaint)
    renderer.off("focus", repaint)
  }
}
