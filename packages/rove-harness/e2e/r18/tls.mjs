import tls from "node:tls"; import net from "node:net"; import fs from "node:fs"
const d = "/tmp/r18"
let n = 0; setInterval(() => fs.writeFileSync(d + "/bytes", String(n)), 200)
tls.createServer({ key: fs.readFileSync(d + "/s.key"), cert: fs.readFileSync(d + "/s.pem") }, (c) => {
  const s = net.connect(8797, "127.0.0.1"); s.on("data", (b) => (n += b.length)); c.pipe(s).pipe(c); c.on("error", () => s.destroy()); s.on("error", () => c.destroy())
}).listen(8443, "127.0.0.1")
