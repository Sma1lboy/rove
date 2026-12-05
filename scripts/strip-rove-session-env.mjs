export const SESSION_ENV = ["ROVE_DAEMON_SOCKET_PATH", "ROVE_TASK_ID", "ROVE_TAB_ID", "ROVE_TERMINAL_PTY"]
for (const key of SESSION_ENV) delete process.env[key]
