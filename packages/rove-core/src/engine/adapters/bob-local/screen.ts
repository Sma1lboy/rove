import type { EngineScreenManifest } from "../../screen/screen-state.ts"

export const BOB_SCREEN_MANIFEST: EngineScreenManifest = {
  rules: [
    { state: "blocked", any: ["complete sign-in in your browser"] },
    { state: "blocked", all: ["do you trust this folder?"], any: ["trust folder", "don't trust"] },
    { state: "blocked", all: ["approve once"], any: ["reject", "always allow"] },
    { state: "working", any: ["enter to steer", "tab to queue"] },
    { state: "idle", lineRegex: ["^\\s*\\w[\\w ]* mode( \u00b7|\\s*$)"] },
  ],
}
