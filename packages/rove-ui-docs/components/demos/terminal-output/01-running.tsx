import { TerminalOutput } from "@sma1lboy/rove-ui/ai/terminal-output.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useEffect, useState } from "react"

const ESC = "\u001b"
const LINES = [
  `${ESC}[1mbun install${ESC}[0m ${ESC}[2mv1.3.13${ESC}[0m`,
  "",
  `${ESC}[36mResolving${ESC}[0m dependencies`,
  `${ESC}[36mResolved${ESC}[0m 412 packages`,
  `${ESC}[2m[1/4]${ESC}[0m Fetching packages  12%`,
  `\r${ESC}[K${ESC}[2m[1/4]${ESC}[0m Fetching packages  48%`,
  `\r${ESC}[K${ESC}[2m[1/4]${ESC}[0m Fetching packages  91%`,
  `\r${ESC}[K${ESC}[2m[1/4]${ESC}[0m Fetched 412 packages`,
  `${ESC}[2m[2/4]${ESC}[0m Linking`,
  `${ESC}[33mwarn${ESC}[0m: esbuild has a postinstall script that was not run`,
  `${ESC}[2m[3/4]${ESC}[0m Running the postinstall of 2 packages`,
  `${ESC}[2m[4/4]${ESC}[0m Saving the lockfile`,
  "",
  `${ESC}[32m+${ESC}[0m stripe${ESC}[2m@17.4.0${ESC}[0m`,
  `${ESC}[32m+${ESC}[0m zod${ESC}[2m@3.24.1${ESC}[0m`,
  "",
  `${ESC}[32m 412 packages installed${ESC}[0m ${ESC}[2m[3.41s]${ESC}[0m`,
]
const join = (lines: readonly string[]) =>
  lines.reduce((out, line) => (line.startsWith("\r") || !out ? out + line : `${out}\n${line}`), "")

export default function TerminalOutputRunning() {
  const [run, setRun] = useState({ since: Date.now(), shown: LINES.length })
  const done = run.shown >= LINES.length
  useEffect(() => {
    if (done && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const id = window.setTimeout(
      () => setRun(done ? { since: Date.now(), shown: 1 } : { since: run.since, shown: run.shown + 1 }),
      done ? 4000 : 380,
    )
    return () => window.clearTimeout(id)
  }, [done, run])
  return (
    <div className="flex w-full max-w-xl flex-col items-start gap-3">
      <TerminalOutput
        className="w-full"
        cwd="~/shop"
        command="bun install"
        output={join(LINES.slice(0, run.shown))}
        running={!done}
        since={run.since}
        exitCode={done ? 0 : undefined}
        duration={done ? "3.4s" : undefined}
        maxHeight={220}
      />
      <Button onClick={() => setRun({ since: Date.now(), shown: 1 })}>Replay</Button>
    </div>
  )
}
