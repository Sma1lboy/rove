export const SETTING_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/

export const RESERVED_SETTING_KEYS = [
  "PATH",
  "HOME",
  "SHELL",
  "IFS",
  "LD_PRELOAD",
  "LD_LIBRARY_PATH",
  "LD_AUDIT",
  "DYLD_INSERT_LIBRARIES",
  "DYLD_LIBRARY_PATH",
  "DYLD_FRAMEWORK_PATH",
  "NODE_OPTIONS",
  "BUN_INSPECT",
  "PYTHONPATH",
  "PYTHONSTARTUP",
  "PERL5OPT",
  "PERL5LIB",
  "RUBYOPT",
  "BASH_ENV",
  "ENV",
  "GIT_SSH_COMMAND",
  "GIT_SSH",
  "GIT_EXTERNAL_DIFF",
  "GIT_PAGER",
  "PAGER",
  "EDITOR",
  "VISUAL",
] as const

export function settingKeyRejection(key: string): string | null {
  if (!SETTING_KEY_RE.test(key)) return `\`${key}\` is not a valid env var name (${SETTING_KEY_RE.source})`
  if ((RESERVED_SETTING_KEYS as readonly string[]).includes(key)) {
    return `\`${key}\` is reserved; it steers how the plugin's own process runs`
  }
  return null
}
