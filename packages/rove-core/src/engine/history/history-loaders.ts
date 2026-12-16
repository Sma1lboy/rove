import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { ACP_PROTOCOL } from "../adapters/acp-local/adapter.ts"
import type { EngineHistoryReader } from "../core/registry.ts"
import { EMPTY_HISTORY } from "./empty-history.ts"

export const HISTORY_LOADERS: Readonly<Record<string, () => Promise<EngineHistoryReader>>> = {
  claude: () => import("../adapters/claude-code-local/history.ts").then((m) => m.claudeHistoryReader),
  codex: () => import("../adapters/codex-local/history.ts").then((m) => m.codexHistoryReader),
  bob: () => import("../adapters/bob-local/history.ts").then((m) => m.bobHistoryReader),
  copilot: () => import("../adapters/copilot-local/history.ts").then((m) => m.copilotHistoryReader),
  kimi: () => import("../adapters/kimi-local/history.ts").then((m) => m.kimiHistoryReader),
  pi: () => import("../adapters/pi-local/history.ts").then((m) => m.piHistoryReader),
  omp: () => import("../adapters/pi-local/history.ts").then((m) => m.ompHistoryReader),
  [ACP_PROTOCOL]: () => import("../adapters/acp-local/history.ts").then((m) => m.acpHistoryReader),
}

export async function structuredHistoryReader(protocol: VendorId): Promise<EngineHistoryReader | null> {
  const load = HISTORY_LOADERS[protocol]
  const reader = load ? await load() : (await import("../core/registry.ts")).engineEntry(protocol).history
  return reader.readHistory === EMPTY_HISTORY.readHistory ? null : reader
}
