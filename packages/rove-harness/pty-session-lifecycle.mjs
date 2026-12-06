
const DEFAULT_SUBMIT_DELAYS = {
  spawnedPasteMs: 2500,
  existingPasteMs: 0,
  enterMs: 150,
}

const DEFAULT_MAX_SESSIONS = 64

const DEFAULT_DETACH_GRACE_MS = 10 * 60 * 1000

const DEFAULT_BACKPRESSURE = {
  highWaterBytes: 1 << 20,
  lowWaterBytes: 1 << 18,
  drainPollMs: 50,
}

export function pickEvictableTab(sessions) {
  for (const [tabId, entry] of sessions) {
    if (entry.sockets.size === 0) return tabId
  }
  return null
}

export function shouldPausePty(sockets, highWaterBytes) {
  for (const ws of sockets) {
    if (ws.readyState === ws.OPEN && ws.bufferedAmount > highWaterBytes) {
      return true
    }
  }
  return false
}

export function shouldResumePty(sockets, lowWaterBytes) {
  for (const ws of sockets) {
    if (ws.readyState === ws.OPEN && ws.bufferedAmount > lowWaterBytes) {
      return false
    }
  }
  return true
}

export function createPtySessionManager({
  fetchSpec,
  spawnPty,
  terminatePty = (pty) => pty.kill(),
  createScrollback,
  scrollbackCap,
  env,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
  submitDelays = DEFAULT_SUBMIT_DELAYS,
  maxSessions = DEFAULT_MAX_SESSIONS,
  detachGraceMs = DEFAULT_DETACH_GRACE_MS,
  backpressure = DEFAULT_BACKPRESSURE,
  createCast = null,
  createScreen = null,
}) {
  const sessions = new Map()
  const pendingSpawns = new Map()
  let stopped = false
  const casts = new Map()

  function applyBackpressure(entry) {
    if (entry.paused) return
    if (!shouldPausePty(entry.sockets, backpressure.highWaterBytes)) return
    entry.paused = true
    try {
      entry.pty.pause?.()
    } catch {
    }
    if (entry.drainTimer !== null) return
    entry.drainTimer = setIntervalFn(() => {
      if (!shouldResumePty(entry.sockets, backpressure.lowWaterBytes)) return
      clearDrainTimer(entry)
      entry.paused = false
      try {
        entry.pty.resume?.()
      } catch {
      }
    }, backpressure.drainPollMs)
  }

  function clearDrainTimer(entry) {
    if (entry.drainTimer !== null) {
      clearIntervalFn(entry.drainTimer)
      entry.drainTimer = null
    }
  }

  function armDetachTimer(tabId, entry) {
    if (entry.detachTimer !== null || entry.sockets.size > 0) return
    entry.detachTimer = setTimeoutFn(() => {
      entry.detachTimer = null
      if (sessions.get(tabId) === entry && entry.sockets.size === 0) closeSession(tabId)
    }, detachGraceMs)
  }

  function clearDetachTimer(entry) {
    if (entry.detachTimer !== null) {
      clearTimeoutFn(entry.detachTimer)
      entry.detachTimer = null
    }
  }

  function spawnSession(tabId, spec, cols, rows) {
    if (sessions.size >= maxSessions && !sessions.has(tabId)) {
      const victim = pickEvictableTab(sessions)
      if (victim === null) {
        throw new Error(`pty session limit reached (${maxSessions})`)
      }
      closeSession(victim)
    }
    const [cmd, ...args] = spec.command
    const spawnEnv = typeof env === "function" ? env() : env
    let pty
    try {
      pty = spawnPty(cmd, args, {
        name: "xterm-256color",
        cols,
        rows,
        cwd: spec.cwd,
        env: spawnEnv,
      })
    } catch (error) {
      const path = typeof spawnEnv.PATH === "string" && spawnEnv.PATH ? "set" : "missing"
      throw new Error(`PTY spawn failed (command ${cmd}, cwd ${spec.cwd}, PATH ${path}): ${error instanceof Error ? error.message : String(error)}`)
    }
    let cast = null
    if (createCast) {
      cast = casts.get(tabId) ?? null
      if (cast) cast.respawn(cols, rows)
      else casts.set(tabId, (cast = createCast({ cols, rows })))
    }
    const entry = {
      pty,
      scrollback: createScrollback(scrollbackCap),
      sockets: new Set(),
      paused: false,
      drainTimer: null,
      detachTimer: null,
      cast,
      screen: createScreen ? createScreen({ cols, rows }) : null,
    }
    pty.onData((data) => {
      entry.scrollback.push(data)
      entry.cast?.output(data)
      entry.screen?.output(data)
      for (const ws of entry.sockets) {
        if (ws.readyState === ws.OPEN) ws.send(data)
      }
      applyBackpressure(entry)
    })
    pty.onExit(() => {
      clearDrainTimer(entry)
      entry.screen?.dispose()
      for (const ws of entry.sockets) {
        if (ws.readyState === ws.OPEN) ws.close(1000, "engine exited")
      }
      clearDetachTimer(entry)
      if (sessions.get(tabId) === entry) sessions.delete(tabId)
    })
    sessions.set(tabId, entry)
    armDetachTimer(tabId, entry)
    return entry
  }

  function schedulePaste(entry, text, pasteDelay) {
    setTimeoutFn(() => {
      try {
        entry.pty.write(`\x1b[200~${text}\x1b[201~`)
      } catch {
        return
      }
      setTimeoutFn(() => {
        try {
          entry.pty.write("\r")
        } catch {
        }
      }, submitDelays.enterMs)
    }, pasteDelay)
  }

  async function ensureSession(tabId, taskId, mode, cols, rows) {
    if (stopped) throw new Error("PTY server is shutting down")
    const existing = sessions.get(tabId)
    if (existing) return existing
    const inflight = pendingSpawns.get(tabId)
    if (inflight) return inflight
    const p = (async () => {
      const spec = await fetchSpec(taskId, mode)
      if (stopped) throw new Error("PTY server is shutting down")
      let entry = sessions.get(tabId)
      const spawned = !entry
      if (!entry) entry = spawnSession(tabId, spec, cols, rows)
      if (spawned && spec.firstMessage) schedulePaste(entry, spec.firstMessage, submitDelays.spawnedPasteMs)
      return entry
    })()
    pendingSpawns.set(tabId, p)
    try {
      return await p
    } finally {
      pendingSpawns.delete(tabId)
    }
  }

  function safePty(tabId, entry, fn) {
    if (sessions.get(tabId) !== entry) return
    try {
      fn(entry.pty)
    } catch {
    }
  }

  function resizePty(tabId, entry, cols, rows) {
    safePty(tabId, entry, (pty) => {
      pty.resize(cols, rows)
      entry.cast?.resize(cols, rows)
      entry.screen?.resize(cols, rows)
    })
  }

  async function attachSocket({ ws, tabId, taskId, mode, cols, rows }) {
    const entry = await ensureSession(tabId, taskId, mode, cols, rows)
    if (ws.readyState !== ws.OPEN) return entry
    const replay = entry.scrollback.length() > 0 ? entry.scrollback.replay() : ""
    entry.sockets.add(ws)
    clearDetachTimer(entry)
    if (replay && ws.readyState === ws.OPEN) ws.send(replay)
    if (replay) resizePty(tabId, entry, cols, Math.max(1, rows - 1))
    resizePty(tabId, entry, cols, rows)

    ws.on("message", (raw) => {
      const text = raw.toString()
      if (text.startsWith("{")) {
        try {
          const msg = JSON.parse(text)
          if (msg && msg.type === "resize" && Number.isFinite(msg.cols) && Number.isFinite(msg.rows)) {
            resizePty(tabId, entry, Math.max(1, msg.cols | 0), Math.max(1, msg.rows | 0))
            return
          }
        } catch {
        }
      }
      safePty(tabId, entry, (pty) => pty.write(text))
    })

    ws.on("close", () => {
      entry.sockets.delete(ws)
      if (sessions.get(tabId) === entry) armDetachTimer(tabId, entry)
    })

    return entry
  }

  function closeSession(tabId) {
    const entry = sessions.get(tabId)
    if (!entry) return false
    clearDrainTimer(entry)
    clearDetachTimer(entry)
    sessions.delete(tabId)
    entry.screen?.dispose()
    try {
      terminatePty(entry.pty)
    } catch {
    }
    return true
  }

  async function sendText({ tabId, taskId, text }) {
    let entry = sessions.get(tabId)
    let spawned = false
    if (!entry && taskId) {
      entry = await ensureSession(tabId, taskId, "engine", 80, 24)
      spawned = true
    }
    if (!entry) return { sent: false, spawned: false, missing: true }

    const target = entry
    const pasteDelay = spawned ? submitDelays.spawnedPasteMs : submitDelays.existingPasteMs
    schedulePaste(target, text, pasteDelay)
    return { sent: true, spawned }
  }

  function sendKeys(tabId, data) {
    const entry = sessions.get(tabId)
    if (!entry) return false
    safePty(tabId, entry, (pty) => pty.write(data))
    return true
  }

  function readScreen(tabId) {
    return sessions.get(tabId)?.screen?.snapshot() ?? null
  }

  function markCast(tabId, label) {
    const cast = casts.get(tabId)
    if (!cast) return false
    cast.mark(label)
    return true
  }

  function takeCast(tabId) {
    const cast = casts.get(tabId)
    if (!cast) return null
    casts.delete(tabId)
    return cast.serialize()
  }

  function shutdown() {
    stopped = true
    for (const tabId of sessions.keys()) closeSession(tabId)
    pendingSpawns.clear()
  }

  return {
    attachSocket,
    closeSession,
    ensureSession,
    sendText,
    sendKeys,
    readScreen,
    markCast,
    takeCast,
    shutdown,
    sessionCount: () => sessions.size,
    pendingSpawnCount: () => pendingSpawns.size,
  }
}
