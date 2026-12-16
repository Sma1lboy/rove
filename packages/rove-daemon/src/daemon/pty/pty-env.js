const IDENTITY_VARS = new Set([
  "TERM_PROGRAM",
  "TERM_PROGRAM_VERSION",
  "TERM_SESSION_ID",
  "TERM_FEATURES",
  "LC_TERMINAL",
  "LC_TERMINAL_VERSION",
  "__CFBundleIdentifier",
  "VTE_VERSION",
  "WT_SESSION",
  "WT_PROFILE_ID",
  "TMUX",
  "TMUX_PANE",
  "ZELLIJ",
  "STY",
  "WINDOW",
])

const PARENT_AGENT_VARS = new Set([
  "CLAUDECODE",
  "CLAUDE_CODE_CHILD_SESSION",
  "CLAUDE_CODE_SESSION_ID",
  "CLAUDE_CODE_SESSION_ATTENDED",
  "CLAUDE_CODE_ENTRYPOINT",
  "CLAUDE_CODE_EXECPATH",
  "CLAUDE_PID",
  "CLAUDE_EFFORT",
])

export function dropParentAgentSession(env = process.env) {
  for (const key of PARENT_AGENT_VARS) delete env[key]
}

const IDENTITY_PREFIXES = ["ITERM_", "KITTY_", "GHOSTTY_", "WEZTERM_", "ALACRITTY_", "KONSOLE_", "ZELLIJ_"]

export function embeddedTerminalEnv(base, overrides = {}) {
  const env = {}
  for (const [key, value] of Object.entries(base)) {
    if (IDENTITY_VARS.has(key) || PARENT_AGENT_VARS.has(key)) continue
    if (IDENTITY_PREFIXES.some((prefix) => key.startsWith(prefix))) continue
    if (key === "NO_COLOR" || (key === "FORCE_COLOR" && (value === "0" || value === "false"))) continue
    env[key] = value
  }
  return { ...env, ...overrides }
}
