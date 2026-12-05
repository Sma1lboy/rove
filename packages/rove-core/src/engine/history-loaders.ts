import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { ACP_PROTOCOL } from "./acp-local/adapter.ts"
import { EMPTY_HISTORY } from "./empty-history.ts"
import type { EngineHistoryReader } from "./registry.ts"

export const HISTORY_LOADERS: Readonly<Record<string, () => Promise<EngineHistoryReader>>> = {
  claude: () => import("./claude-code-local/history.ts").then((m) => m.claudeHistoryReader),
  codex: () => import("./codex-local/history.ts").then((m) => m.codexHistoryReader),
  bob: () => import("./bob-local/history.ts").then((m) => m.bobHistoryReader),
  copilot: () => import("./copilot-local/history.ts").then((m) => m.copilotHistoryReader),
  kimi: () => import("./kimi-local/history.ts").then((m) => m.kimiHistoryReader),
  pi: () => import("./pi-local/history.ts").then((m) => m.piHistoryReader),
  omp: () => import("./pi-local/history.ts").then((m) => m.ompHistoryReader),
  [ACP_PROTOCOL]: () => import("./acp-local/history.ts").then((m) => m.acpHistoryReader),
}

export async function structuredHistoryReader(protocol: VendorId): Promise<EngineHistoryReader | null> {
  const load = HISTORY_LOADERS[protocol]
  const reader = load ? await load() : (await import("./registry.ts")).engineEntry(protocol).history
  return reader.readHistory === EMPTY_HISTORY.readHistory ? null : reader
}
