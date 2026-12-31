export const RUNNING = [{ key: "t::tab-1", pid: 123, alive: true, command: ["claude"], title: "" }]

export const host = {
  sessions: [] as unknown[],
  calls: [] as Array<{ name: string; payload: Record<string, unknown> }>,
  created: true,
  screen: "",
  screens: [] as string[],
  afterOpen: null as unknown[] | null,
  engine: "none",
}

export const presence = {
  enginePresence: async () => ({ kind: host.engine, vendor: "claude" }),
}

export const sessionHost = {
  ensureHostedSessionHost: async () => ({
    rpc: {
      request: async (name: string, payload: Record<string, unknown> = {}) => {
        host.calls.push({ name, payload })
        if (name === "pty.list") return { sessions: host.sessions, admissionToken: "test" }
        if (name.startsWith("pty.open") && host.afterOpen) host.sessions = host.afterOpen
        if (name === "pty.open") return { replay: "", alive: true, created: host.created, respawned: !host.created }
        if (name === "pty.peek")
          return { alive: true, data: Buffer.from(host.screens.shift() ?? host.screen).toString("base64") }
        return {}
      },
    },
    close() {},
  }),
}

export function resetHost(): void {
  Object.assign(host, {
    sessions: [],
    calls: [],
    created: true,
    screen: "",
    screens: [],
    afterOpen: null,
    engine: "none",
  })
}
