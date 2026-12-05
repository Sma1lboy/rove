---
"@sma1lboy/rove": patch
---

[daemon] Daemon and PTY host Unix sockets now bind privately at `0o600`, probe existing sockets before replacing stale ones with a single atomic `rename`, and re-verify `(dev, ino)` ownership under lock before unlinking on shutdown so concurrent starts and restarts no longer hit `ENOENT`/`ECONNREFUSED` or clobber a new owner's socket.
