---
"@sma1lboy/rove": patch
---

[cli][daemon] Work on a Windows computer over SSH no longer hangs. `rx 'python -' <<'EOF'`, `rx 'cat > file'` and long commands could wait forever when several commands ran at the same time. Each command now has its own SSH connection, so the `Session open refused by peer` message is gone too, and a connection Windows turns away because many open at once is tried again before the command starts. Stopping `rx`, or losing the connection, now also ends the command and everything it started on Windows. Sessions you already have get this once Rove restarts.
