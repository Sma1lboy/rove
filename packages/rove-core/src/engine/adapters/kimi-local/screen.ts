import type { EngineScreenManifest } from "../../screen/screen-state.ts"

export const KIMI_SCREEN_MANIFEST: EngineScreenManifest = {
  rules: [
    { state: "blocked", all: ["↵ confirm"], any: ["approve", "reject", "revise"] },
    { state: "blocked", all: ["↑↓ navigate", "esc exit"] },
    { state: "blocked", all: ["↑↓ select", "esc cancel"] },
    {
      state: "working",
      lineRegex: ["^\\s*(🌕|🌖|🌗|🌘|🌑|🌒|🌓|🌔)", "^\\s*[\\u2800-\\u28FF]+\\s*(thinking|working|using )"],
    },
  ],
}
