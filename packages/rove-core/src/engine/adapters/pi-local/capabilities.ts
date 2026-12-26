import type { EngineCapabilities, EngineIdentity } from "@sma1lboy/rove-core/types/engine.ts"

export const piCapabilities: EngineCapabilities = { interruptSequence: "\u001b" }
export const ompCapabilities: EngineCapabilities = {
  interruptSequence: "\u001b",
  inlineImageEnv: { PI_FORCE_IMAGE_PROTOCOL: "kitty", PI_KITTY_PLACEHOLDERS: "1", PI_FORCE_HYPERLINKS: "1" },
  pasteMenuLines: 100,
}

export const piIdentity: EngineIdentity = { shortName: "Pi" }
export const ompIdentity: EngineIdentity = { shortName: "OMP" }
