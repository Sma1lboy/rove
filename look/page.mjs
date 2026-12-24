import http from "node:http"
import { webkit } from "playwright"
const worker = `onmessage=e=>{const c=e.data;const g=c.getContext("webgl2")||c.getContext("webgl");const d=g?null:c.getContext("2d");let n=0;postMessage(g?"gl":d?"2d":"none");const f=()=>{n++;if(g){g.clearColor(n%60/60,0,0,1);g.clear(g.COLOR_BUFFER_BIT);const t=g.createTexture();g.bindTexture(g.TEXTURE_2D,t);g.texImage2D(g.TEXTURE_2D,0,g.RGBA,256,256,0,g.RGBA,g.UNSIGNED_BYTE,null);g.deleteTexture(t)}else if(d){d.fillRect(n%200,0,9,9)}(self.requestAnimationFrame||(q=>setTimeout(q,16)))(f)};f()}`
const html = `<body><script>const u=URL.createObjectURL(new Blob([${JSON.stringify(worker)}]));window.ws=[];window.said=[];window.add=()=>{const c=document.createElement("canvas");c.width=760;c.height=900;document.body.append(c);const o=c.transferControlToOffscreen();const w=new Worker(u);w.onmessage=e=>said.push(e.data);w.postMessage(o,[o]);ws.push(w)};add();add()</script>`
const server = http.createServer((_, r) => { r.setHeader("content-type", "text/html"); r.end(html) })
await new Promise((ok) => server.listen(0, ok))
const url = `http://localhost:${server.address().port}`
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms))
if (process.argv[2] === "live") {
  const b = await webkit.launch(); const p = await b.newPage(); await p.goto(url); await wait(3000)
  console.log("workers draw with", await p.evaluate(() => said.join()))
  await wait(35000)
  await p.evaluate(() => { for (const w of ws) w.terminate() }); await wait(5000)
  await p.evaluate(() => add()); await wait(2000)
  await Promise.race([b.close(), wait(20000)])
} else {
  const end = Date.now() + Number(process.argv[2]) * 1000; let n = 0
  while (Date.now() < end) {
    let b; try { b = await webkit.launch({ timeout: 20000 }) } catch (e) { console.log(String(e).split('\n')[0]); await wait(1000); continue }
    try {
      const pages = await Promise.all([0, 1].map(async () => { const p = await b.newPage(); await p.goto(url); return p }))
      await wait(300 + Math.random() * 1200)
      if (n % 3 === 1) await Promise.all(pages.map((p) => p.evaluate(() => { for (const w of ws) w.terminate() })))
      if (n % 3 === 2) await Promise.all(pages.map((p) => p.close()))
    } catch {}
    await Promise.race([b.close().catch(() => {}), wait(8000)]); n++
  }
  console.log("browsers closed", n)
}
process.exit(0)
