import { recordPtyExit } from "@sma1lboy/rove-daemon/daemon/pty/pty-exit-store.ts"
const [path, name, count] = process.argv.slice(2)
for (let i = 0; i < Number(count); i++)
  recordPtyExit(
    { key: `${name}::tab-${i}`, pid: 1, exit: { code: 1, signal: null, at: "2026-08-11T00:00:00.000Z" }, tail: "x\n" },
    path!,
  )
