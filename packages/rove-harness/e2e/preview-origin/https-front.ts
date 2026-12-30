import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { createServer } from "node:http"
import { type AddressInfo, type Server, connect } from "node:net"
import { join } from "node:path"
import { Transform } from "node:stream"
import { createServer as createTlsServer } from "node:tls"

const listening = async (server: Server): Promise<number> => {
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready))
  return (server.address() as AddressInfo).port
}

const late = (ms: number) => () =>
  new Transform({
    transform(chunk, _encoding, done) {
      setTimeout(() => this.push(chunk), ms)
      done()
    },
    flush: (done) => void setTimeout(done, ms),
  })

export async function httpsFront(root: string, bridgePort: number, farMs = 0) {
  const [key, cert] = [join(root, "key.pem"), join(root, "cert.pem")]
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=rove.example.com", "-keyout", key, "-out", cert], { stdio: "ignore" })
  const tls = createTlsServer({ key: readFileSync(key), cert: readFileSync(cert) }, (from) => {
    const to = connect(bridgePort, "127.0.0.1")
    for (const socket of [from, to]) socket.on("error", () => void (from.destroy(), to.destroy()))
    if (farMs === 0) from.pipe(to).pipe(from)
    else {
      const far = late(farMs)
      from.pipe(far()).pipe(to).pipe(far()).pipe(from)
    }
  })
  const tlsPort = await listening(tls)
  const proxy = createServer((_, res) => void res.writeHead(502).end())
  proxy.on("connect", (req, from, head) => {
    const mine = /\.example\.(com|net):443$/.test(req.url ?? "")
    if (!mine) return void from.end("HTTP/1.1 502 Not Here\r\n\r\n")
    const to = connect(tlsPort, "127.0.0.1", () => {
      from.write("HTTP/1.1 200 OK\r\n\r\n")
      to.write(head)
      from.pipe(to).pipe(from)
    })
    for (const socket of [from, to]) socket.on("error", () => void (from.destroy(), to.destroy()))
  })
  const proxyPort = await listening(proxy)
  return {
    proxy: `http://127.0.0.1:${proxyPort}`,
    stop: () => {
      tls.close()
      proxy.close()
    },
  }
}
