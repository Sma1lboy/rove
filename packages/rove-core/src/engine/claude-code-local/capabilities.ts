import type { EngineCapabilities, EngineIdentity } from "@sma1lboy/rove-core/types/engine.ts"

export const claudeCapabilities: EngineCapabilities = {
  interruptSequence: "\u001b",
}

export const claudeIdentity: EngineIdentity = {
  shortName: "Claude",
}
