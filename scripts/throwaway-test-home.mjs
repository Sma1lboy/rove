import { existsSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

export const ENGINE_HOME_OVERRIDES = [
  "CLAUDE_CONFIG_DIR",
  "CODEX_HOME",
  "COPILOT_HOME",
  "KIMI_CODE_HOME",
  "PI_CODING_AGENT_DIR",
  "GROK_HOME",
  "CURSOR_CONFIG_DIR",
  "QODER_CONFIG_DIR",
  "QWEN_HOME",
  "CODEBUDDY_CONFIG_DIR",
  "DEEPAGENTS_HOME",
  "GEMINI_CLI_HOME",
  "XDG_CONFIG_HOME",
]

for (const key of ENGINE_HOME_OVERRIDES) delete process.env[key]
if (process.platform === "linux" && !process.env.TMPDIR && existsSync("/dev/shm")) process.env.TMPDIR = "/dev/shm"
const home = mkdtempSync(join(tmpdir(), "rove-test-user-home-"))
process.env.HOME = home
process.env.USERPROFILE = home
