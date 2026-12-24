import { spawnSync } from "node:child_process"
import { userInfo } from "node:os"
import { RemoteExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"

let runs = 0
export const count = () => runs
const real = new RemoteExecHost({
  host: "127.0.0.1",
  user: userInfo().username,
  port: Number(process.env.ROVE_FAR_PORT ?? 2222),
  auth: { kind: "key", keyPath: "/tmp/far/key" },
  controlPath: "/tmp/far/cm-%p",
})
export const ssh = Object.create(real) as RemoteExecHost
ssh.run = (argv, opts) => {
  runs++
  return real.run(argv, opts).then((out) => {
    if (/refused by peer|reset by/i.test(out.stderr)) {
      const ps = spawnSync("ps", ["-Ao", "pid,ppid,etimes,stat,args", "--forest"], { encoding: "utf8" }).stdout
      const lines = ps.split("\n").filter((line) => /sshd|cm-|git|sh -c/.test(line))
      console.log(`REFUSED run ${runs} exit ${out.exitCode} ${out.stderr.trim()}\n${lines.join("\n").slice(0, 5000)}`)
    }
    return out
  })
}
