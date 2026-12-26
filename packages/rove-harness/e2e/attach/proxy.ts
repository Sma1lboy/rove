import { type Server, type Socket, connect, createServer } from "node:net"

export interface Hop {
  readonly port: number
  cut(): void
  offline(on: boolean): void
  close(): Promise<void>
}

export async function hop(target: number): Promise<Hop> {
  let to = target
  let refusing = false
  const live = new Set<{ readonly client: Socket; readonly upstream: Socket }>()
  const server: Server = createServer((client) => {
    if (refusing) {
      client.destroy()
      return
    }
    const upstream = connect(to, "127.0.0.1")
    const pair = { client, upstream }
    live.add(pair)
    const gone = () => {
      live.delete(pair)
      client.destroy()
      upstream.destroy()
    }
    client.on("error", gone)
    upstream.on("error", gone)
    client.on("close", () => {
      live.delete(pair)
      if (!upstream.destroyed) upstream.end()
    })
    client.pipe(upstream)
    upstream.pipe(client)
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const port = (server.address() as { port: number }).port
  return {
    port,
    cut() {
      for (const { client, upstream } of live) {
        client.resetAndDestroy()
        upstream.destroy()
      }
      live.clear()
    },
    offline(on) {
      refusing = on
    },
    close: () =>
      new Promise<void>((resolve) => {
        for (const { client, upstream } of live) {
          client.destroy()
          upstream.destroy()
        }
        server.close(() => resolve())
      }),
  }
}
