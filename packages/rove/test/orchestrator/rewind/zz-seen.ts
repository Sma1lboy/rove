import { userInfo } from "node:os"
import { RemoteExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"

const real = new RemoteExecHost({
  host: "127.0.0.1",
  user: userInfo().username,
  port: Number(process.env.ROVE_FAR_PORT ?? 2222),
  auth: { kind: "key", keyPath: "/tmp/far/key" },
  controlPath: "/tmp/far/cm-%p",
})
export const ssh = Object.create(real) as RemoteExecHost
export const seen = { open: 0, most: 0, refused: 0, dropped: 0 }
ssh.run = async (argv, opts) => {
  seen.most = Math.max(seen.most, ++seen.open)
  const out = await real.run(argv, opts)
  seen.open--
  if (/refused by peer/.test(out.stderr)) seen.refused++
  if (out.exitCode === 255) seen.dropped++
  return out
}
