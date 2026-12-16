import type { EngineScreenManifest } from "../../screen/screen-state.ts"

export const OMP_SCREEN_MANIFEST: EngineScreenManifest = {
  rules: [
    { state: "blocked", all: ["allow tool"], any: ["approve", "deny"] },
    { state: "working", lineRegex: ["^\\s*[\\u2800-\\u28FF]{1,2}\\s+\\d+s\\s+·"] },
    { state: "idle", lineRegex: ["^\\s*·\\s+\\S+.*·"] },
  ],
}

export const PI_SCREEN_MANIFEST: EngineScreenManifest = {
  rules: [
    { state: "blocked", all: ["trust project folder?"] },
    { state: "blocked", all: ["↑↓ navigate", "escape/ctrl+c cancel"] },
    { state: "working", any: ["working..."] },
    { state: "idle", lineRegex: ["^\\s*[↑↓]\\s*\\d"] },
  ],
}
