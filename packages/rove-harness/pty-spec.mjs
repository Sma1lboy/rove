
export function createSpecFetcher({ env = process.env } = {}) {
  return async function fetchSpec(_taskId, _mode) {
    if (!env.ROVE_PTY_DEV_COMMAND) {
      throw new Error(
        "ROVE_PTY_DEV_COMMAND is unset — the sidecar has no other way to resolve a launch spec since the daemon web transport was removed in 0.9.x",
      )
    }
    return {
      cwd: env.ROVE_PTY_DEV_CWD ?? process.cwd(),
      command: [env.ROVE_PTY_DEV_SHELL ?? "/bin/sh", "-lc", env.ROVE_PTY_DEV_COMMAND],
    }
  }
}
