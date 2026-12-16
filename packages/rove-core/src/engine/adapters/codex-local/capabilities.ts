import type { EngineCapabilities, EngineIdentity } from "@sma1lboy/rove-core/types/engine.ts"
import { codexTerminalPresentation } from "./terminal-presentation"

export const codexCapabilities: EngineCapabilities = {
  firstPromptImages: {
    kind: "argv",
    build: (argv, images, text) => [...argv, ...images.map((path) => `--image=${path}`), "--", text],
  },
  cursorImageEnv: { TERM_PROGRAM: "rove-kitty" },
  preparePromptSubmission: (prompt) => {
    return /^[\/!]/.test(prompt.trimStart()) ? prompt : `${prompt} `
  },
  beforePromptSubmit: "\x1b[F",
  terminalPresentation: codexTerminalPresentation,
  interruptSequence: "\u001b",
}

export const codexIdentity: EngineIdentity = {
  shortName: "Codex",
}
