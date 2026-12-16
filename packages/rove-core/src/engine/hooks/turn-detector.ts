import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { engineEntry } from "../core/registry.ts"
import type { EngineTurnDetector } from "./turn-detectors.ts"

export {
  type ChatTabTurnState,
  type ClaudeTurnDetectorDeps,
  type CodexTurnDetectorDeps,
  type TranscriptScan,
  type TurnCompletionMarker,
  ClaudeTurnDetector,
  CodexTurnDetector,
  EngineTurnDetector,
  UnknownTurnDetector,
  latestClaudeCompletionMarkerFromJsonl,
  latestCodexCompletionMarkerFromJsonl,
} from "./turn-detectors.ts"

export function createEngineTurnDetector(vendor: VendorId): EngineTurnDetector {
  return engineEntry(vendor).createTurnDetector()
}
