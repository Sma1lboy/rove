import { type Server, type Socket, connect, createServer } from "node:net"

export interface Hop {
  readonly port: number
  zombify(): void
  cut(): void
  offline(on: boolean): void
  retarget(port: number): void
  close(): Promise<void>
}

export async function hop(target: number): Promise<Hop> {
  let to = target
  let refusing = false
  const live = new Set<{ readonly c: Socket; readonly u: Socket }>()
  const dead = new Set<{ readonly c: Socket; readonly u: Socket }>()
  const server: Server = createServer((c) => {
    if (refusing) {
      c.destroy()
      return
    }
    const u = connect(to, "127.0.0.1")
    const pair = { c, u }
    live.add(pair)
    c.pipe(u)
    u.pipe(c)
    const end = () => {
      live.delete(pair)
      c.destroy()
      u.destroy()
    }
    c.on("error", end).on("close", end)
    u.on("error", end).on("close", () => c.writableEnded || end())
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const port = (server.address() as { port: number }).port
  return {
    port,
    zombify() {
      for (const { c, u } of live) {
        c.unpipe(u)
        u.unpipe(c)
        c.removeAllListeners("data").on("data", () => {})
        u.removeAllListeners("data").on("data", () => {})
        c.removeAllListeners("close").removeAllListeners("error").on("error", () => {})
        u.removeAllListeners("close").removeAllListeners("error").on("error", () => {})
        dead.add({ c, u })
      }
      live.clear()
    },
    cut() {
      for (const { c, u } of live) {
        c.resetAndDestroy()
        u.destroy()
      }
      live.clear()
    },
    offline(on) {
      refusing = on
    },
    retarget(port) {
      to = port
    },
    close: () =>
      new Promise<void>((resolve) => {
        for (const { c, u } of [...live, ...dead]) {
          c.destroy()
          u.destroy()
        }
        server.close(() => resolve())
      }),
  }
}
