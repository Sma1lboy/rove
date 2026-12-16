import type { EngineCapabilities, EngineIdentity } from "@sma1lboy/rove-core/types/engine.ts"

export const claudeCapabilities: EngineCapabilities = {
  firstPromptImages: {
    kind: "paste",
    ready: (screen, count) => (count ? screen.includes(`[Image #${count}]`) : /^❯/mu.test(screen)),
  },
  interruptSequence: "\u001b",
}

export const claudeIdentity: EngineIdentity = {
  shortName: "Claude",
}
