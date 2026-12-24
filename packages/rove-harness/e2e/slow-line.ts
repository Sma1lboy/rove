import { type Socket, connect, createServer } from "node:net"

export const line = { bytesPerMs: 0, passed: 0 }
let turn: Promise<void> = Promise.resolve()

export async function slowly(url: string): Promise<string> {
  const to = new URL(url)
  const server = createServer({ highWaterMark: 16 * 1024 } as object, (near: Socket) => {
    const far = connect({ port: Number(to.port), host: "127.0.0.1" })
    near.pipe(far)
    far.on("data", (chunk: Buffer) => {
      line.passed += chunk.length
      if (!line.bytesPerMs) return void near.write(chunk)
      far.pause()
      turn = turn.then(async () => {
        near.write(chunk)
        await Bun.sleep(chunk.length / line.bytesPerMs)
        far.resume()
      })
    })
    for (const [one, two] of [[near, far], [far, near]] as const) {
      one.on("close", () => two.destroy())
      one.on("error", () => two.destroy())
    }
  })
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
  server.unref()
  return url.replace(`:${to.port}`, `:${(server.address() as { port: number }).port}`)
}
