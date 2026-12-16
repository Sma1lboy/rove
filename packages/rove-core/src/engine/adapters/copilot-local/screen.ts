import type { EngineScreenManifest } from "../../screen/screen-state.ts"

export const COPILOT_SCREEN_MANIFEST: EngineScreenManifest = {
  rules: [
    {
      state: "blocked",
      any: ["enter to select", "enter to confirm", "enter to submit", "enter accept"],
      all: ["esc"],
    },
    { state: "working", any: ["esc to cancel", "esc cancel", "esc again to cancel", "esc interrupt"] },
  ],
}
