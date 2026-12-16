import type { EngineCapabilities } from "@sma1lboy/rove-core/types/engine.ts"

export const antigravityCapabilities: EngineCapabilities = {
  interruptSequence: "\u001b",
  firstPromptImages: {
    kind: "paste",
    ready: (screen, count) =>
      count ? screen.includes(` ${count} media attached`) : /^> /mu.test(screen) && screen.includes("? for shortcuts"),
  },
}
