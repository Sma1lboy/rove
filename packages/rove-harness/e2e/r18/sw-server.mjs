import https from "node:https"; import fs from "node:fs"
const d = "/tmp/r18"
const SW = `self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (e) => e.waitUntil(clients.claim()))
self.addEventListener("fetch", (e) => { if (new URL(e.request.url).pathname.startsWith("/__port/")) e.respondWith(new Response("from the worker")) })`
const TRY = `async function tryWorker() {
  if (!("serviceWorker" in navigator)) return "no serviceWorker in navigator"
  try {
    await navigator.serviceWorker.register("/sw.js")
    await Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error("never ready")), 8000))])
    for (let i = 0; i < 40 && !navigator.serviceWorker.controller; i++) await new Promise((r) => setTimeout(r, 100))
    return await (await fetch("/__port/x")).text()
  } catch (e) { return "failed: " + e }
}`
const TOP = `<!doctype html><meta name="viewport" content="width=device-width"><meta name="theme-color" content="#ffffff"><title>top</title><body><h1>top</h1><pre id="out"></pre>
<iframe src="https://frames.rovetest.dev:8443/frame.html" style="width:300px;height:80px"></iframe>
<script>${TRY}
window.result = {}
addEventListener("message", (e) => { if (e.data?.frame) { result.frame = e.data.frame; out.textContent = JSON.stringify(result) } })
tryWorker().then((top) => { result.top = top; out.textContent = JSON.stringify(result) })</script>`
const FRAME = `<!doctype html><title>frame</title><body>frame<script>${TRY}
tryWorker().then((frame) => parent.postMessage({ frame }, "*"))</script>`
https.createServer({ key: fs.readFileSync(d + "/s.key"), cert: fs.readFileSync(d + "/s.pem") }, (req, res) => {
  const path = new URL(req.url, "https://x").pathname
  const [type, body] = path === "/" ? ["text/html", TOP] : path === "/frame.html" ? ["text/html", FRAME] : path === "/sw.js" ? ["text/javascript", SW] : ["text/plain", "from the network"]
  res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" }); res.end(body)
}).listen(8443, "127.0.0.1")
