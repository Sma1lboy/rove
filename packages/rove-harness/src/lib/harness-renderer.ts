import type { TerminalRendererMode } from "./terminal-renderer.ts"

export function resolveHarnessRenderer(
  search: URLSearchParams,
): TerminalRendererMode {
  return search.get("renderer") === "dom" ? "dom" : "automatic"
}
