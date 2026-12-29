import type { EngineCapabilities } from "@sma1lboy/rove-core/types/engine.ts"

export const antigravityCapabilities: EngineCapabilities = {
  interruptSequence: "\u001b",
  queuedPromptNow: { offer: "alt+m to send immediately", key: "\u001bm" },
  firstPromptImages: {
    kind: "paste",
    ready: (screen, count) =>
      count ? screen.includes(` ${count} media attached`) : /^> /mu.test(screen) && screen.includes("? for shortcuts"),
  },
}
