import { join, resolve } from "node:path"
import { SLIPS } from "./slips.ts"

const REPO = resolve(import.meta.dirname, "../../../..")
const FONTS = join(REPO, "packages/rove-docs/app/fonts")
const range = (n: number) => Array.from({ length: n }, (_, i) => i)
const NAMES = ["Ada Park", "Ben Ortiz", "Chloé Martin", "Daniel Wu", "Eve Okafor", "Farid Aziz", "Grace Lin", "Hana Sato"]
const LOREM = "The build finished in four minutes, twelve seconds faster than the run before it, and every check that had been red since Tuesday is green again."

const PALETTE = `:root{color-scheme:light dark;--bg:#f6f7f9;--card:#fff;--ink:#17202b;--soft:#667085;--line:#e1e5ea;--brand:#2f6fed;--good:#12805c;--bad:#c23b3b;--head:#fbfcfd}
@media (prefers-color-scheme:dark){:root{--bg:#12151a;--card:#1b2027;--ink:#e7ebf0;--soft:#97a3b3;--line:#2c343e;--brand:#7ba7ff;--good:#54c79c;--bad:#ef7f7f;--head:#20262e}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 -apple-system,"Segoe UI",Roboto,"Noto Sans",sans-serif}a{color:var(--brand)}`

const html = (title: string, style: string, body: string, attrs = "") =>
  `<!doctype html><html lang="en" ${attrs}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${PALETTE}${style}</style></head><body>${body}</body></html>`

const ICON = (d: string) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`
const HOME = ICON('<path d="M3 11 12 3l9 8M5 10v10h14V10"/>')
const BOX = ICON('<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M9 21V9"/>')
const USER = ICON('<circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 15-5 16 0"/>')

const app = html(
  "Projects",
  `#app{display:grid;grid-template-columns:224px 1fr;min-height:100vh}aside{background:var(--card);border-right:1px solid var(--line);padding:16px 12px;position:sticky;top:0;height:100vh}aside b{display:flex;gap:8px;align-items:center;padding:4px 8px 16px}
aside b::before{content:"";width:22px;height:22px;border-radius:6px;background:linear-gradient(135deg,#2f6fed,#8a4df0)}nav a{display:flex;gap:10px;align-items:center;padding:7px 8px;border-radius:7px;color:var(--soft);text-decoration:none}nav a.on{background:color-mix(in srgb,var(--brand) 14%,transparent);color:var(--brand);font-weight:600}
main{padding:24px 28px}.top{display:flex;justify-content:space-between;align-items:center;margin-bottom:20px}h1{font-size:24px;margin:0;letter-spacing:-.02em}.btn{border:0;border-radius:8px;background:var(--brand);color:var(--card);font:600 14px/1 inherit;padding:10px 14px;box-shadow:0 1px 2px #0003,inset 0 1px #fff4}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:16px}.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;box-shadow:0 1px 3px #0000001a,0 8px 24px -12px #0002;transition:transform .2s}.card h3{margin:0 0 4px;font-size:16px}.card p{color:var(--soft);margin:0 0 14px}
.tag{display:inline-block;border-radius:99px;padding:1px 9px;font-size:12px;font-weight:600;background:color-mix(in oklab,var(--good) 16%,transparent);color:var(--good)}.bar{height:6px;border-radius:9px;background:var(--line);overflow:hidden;margin-top:12px}.bar i{display:block;height:100%;background:linear-gradient(90deg,#2f6fed,#12b5a6)}
.people{display:flex;margin-top:12px}.people span{width:26px;height:26px;border-radius:50%;margin-left:-6px;border:2px solid var(--card);background:hsl(var(--h) 60% 55%);color:#fff;font-size:11px;display:grid;place-items:center}.people span:first-child{margin-left:0}
@media(max-width:700px){#app{grid-template-columns:1fr}aside{position:static;height:auto;display:flex;border:0}nav{display:flex}main{padding:16px}}`,
  `<div id="app"></div><script type="module">
const root=document.getElementById("app"),people=${JSON.stringify(NAMES)};
root.innerHTML=\`<aside><b>Workbench</b><nav><a class="on" href="#">${HOME}Projects</a><a href="#">${BOX}Boards</a><a href="#">${USER}People</a></nav></aside><main><div class="top"><h1>Projects</h1><button class="btn">New project</button></div><div class="cards">\${Array.from({length:18},(_,i)=>\`<div class="card" id="c\${i}"><h3>Project \${i+1}</h3><p>\${people[i%8]} moved this \${i+2} hours ago</p><span class="tag">\${i%3?"On track":"Shipped"}</span><div class="bar"><i style="width:\${20+i*4}%"></i></div><div class="people">\${[0,1,2].map(n=>\`<span style="--h:\${(i*40+n*70)%360}">\${people[(i+n)%8][0]}</span>\`).join("")}</div></div>\`).join("")}</div></main>\`
</script>`,
)

const dashboard = html(
  "Traffic",
  `main{padding:20px;max-width:1240px;margin:auto}.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}.kpi,.panel{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px 16px}.kpi b{display:block;font-size:26px;font-variant-numeric:tabular-nums}.kpi small{color:var(--soft)}.up{color:var(--good)}.up::before{content:"▲ ";font-size:10px}
.panel{margin-top:14px;position:relative}.stack{position:relative;height:260px}.stack canvas{position:absolute;inset:0;width:100%;height:100%}.donut{display:flex;gap:18px;align-items:center;flex-wrap:wrap}`,
  `<main><div class="kpis">${["Visits", "Signups", "Revenue", "Errors"].map((k, i) => `<div class="kpi"><small>${k}</small><b>${(12840 / (i + 1)).toFixed(0)}</b><span class="up">${(i + 1) * 1.7}%</span></div>`).join("")}</div>
<div class="panel" id="line"><h3>Visits per hour</h3><div class="stack"><canvas id="a"></canvas><canvas id="over"></canvas></div></div><div class="panel donut"><canvas id="b" width="360" height="360" style="width:180px;height:180px"></canvas><canvas id="c" width="900" height="360" style="width:450px;max-width:100%;height:180px"></canvas></div>
<div class="panel" style="height:500px"><h3>Notes</h3><p>${LOREM}</p></div></main><script>
const dpr=devicePixelRatio,ink=getComputedStyle(document.documentElement).getPropertyValue("--ink");
for(const id of ["a","over"]){const c=document.getElementById(id),r=c.getBoundingClientRect();c.width=r.width*dpr;c.height=r.height*dpr}
{const c=a,x=c.getContext("2d");x.scale(dpr,dpr);const w=c.width/dpr,h=c.height/dpr;x.strokeStyle="#8884";for(let i=0;i<6;i++){x.beginPath();x.moveTo(40,20+i*40.5);x.lineTo(w,20+i*40.5);x.stroke();x.fillStyle=ink;x.font="11px sans-serif";x.fillText(String(500-i*100),4,24+i*40.5)}
for(const [k,col] of [[1,"#2f6fed"],[2,"#e0662f"]]){x.beginPath();for(let i=0;i<=60;i++)x.lineTo(40+i*(w-50)/60,130+Math.sin(i/4*k)*60+Math.cos(i*1.3)*14);x.strokeStyle=col;x.lineWidth=2;x.stroke()}}
over.getContext("2d");{const x=b.getContext("2d");let s=0;for(const [v,col] of [[.4,"#2f6fed"],[.25,"#12b5a6"],[.2,"#e0a92f"],[.15,"#c23b3b"]]){x.beginPath();x.arc(180,180,130,s,s+=v*6.283);x.lineWidth=56;x.strokeStyle=col;x.stroke()}}
{const x=c.getContext("2d");for(let i=0;i<24;i++){x.fillStyle=\`hsl(\${210+i*3} 70% 55%)\`;const h=60+((i*37)%240);x.fillRect(i*37+6,350-h,26,h)}}
</script>`,
)

const table = html(
  "Orders",
  `.wrap{padding:16px}table{border-collapse:collapse;width:100%;background:var(--card);font-size:14px}th,td{border:1px solid var(--line);padding:7px 12px;text-align:left;white-space:nowrap}thead th{position:sticky;top:0;background:var(--head);z-index:2;box-shadow:0 1px 0 var(--line)}tbody tr:nth-child(even){background:color-mix(in srgb,var(--ink) 4%,transparent)}td:first-child,th:first-child{position:sticky;left:0;background:var(--head);z-index:1}thead th:first-child{z-index:3}td.num{text-align:right;font-variant-numeric:tabular-nums}.ok{color:var(--good)}.no{color:var(--bad);font-weight:600}
#pane{height:300px;overflow:auto;border:2px solid var(--line);margin:20px 0}#pane table{width:1500px}`,
  `<div class="wrap"><h2>Orders</h2><table id="big"><thead><tr><th>Order</th><th>Customer</th><th>State</th><th>Total</th><th>City</th></tr></thead><tbody>${range(1500)
    .map((i) => `<tr id="r${i}"><td>#${10400 + i}</td><td>${NAMES[i % 8]}</td><td class="${i % 7 ? "ok" : "no"}">${i % 7 ? "Paid" : "Refused"}</td><td class="num">${((i * 73.31) % 900).toFixed(2)}</td><td>${["Lisbon", "Osaka", "Quito", "Lyon"][i % 4]}</td></tr>`)
    .join("")}</tbody></table></div>`,
)

const pane = html(
  "Stock",
  `.wrap{padding:16px}table{border-collapse:separate;border-spacing:0;font-size:14px;width:1500px}th,td{border-bottom:1px solid var(--line);border-right:1px solid var(--line);padding:8px 12px;text-align:left}thead th{position:sticky;top:0;background:var(--head);z-index:2}td:first-child,th:first-child{position:sticky;left:0;background:var(--card);z-index:1}thead th:first-child{z-index:3}#pane{height:520px;overflow:auto;border:2px solid var(--line);border-radius:10px;background:var(--card)}#pane::-webkit-scrollbar{width:14px;height:14px;background:var(--line)}#pane::-webkit-scrollbar-thumb{background:var(--soft);border-radius:9px}`,
  `<div class="wrap"><h2>Stock by shelf</h2><div id="pane"><table><thead><tr>${range(12).map((i) => `<th>Shelf ${i}</th>`).join("")}</tr></thead><tbody>${range(120)
    .map((r) => `<tr>${range(12).map((c) => `<td>${c ? (r * 31 + c * 17) % 400 : `Item ${r}`}</td>`).join("")}</tr>`)
    .join("")}</tbody></table></div><p>${LOREM}</p></div><script>pane.scrollTo(210,640)</script>`,
)

const CODE = `import { serve } from "./server"\n\nexport async function main(port: number) {\n\tconst app = await serve({ port, dir: "dist" })\n\t// restart when a file changes\n\tapp.watch("src/**/*.ts", () => app.restart())\n\treturn app.url\n}`
const lit = (line: string) =>
  line
    .split(/("[^"]*"|\b(?:import|export|async|function|const|await|return|from)\b)/)
    .map((bit, i) => (i % 2 ? `<span class="${bit.startsWith('"') ? "s" : "k"}">${bit}</span>` : bit.replace(/&/g, "&amp;").replace(/</g, "&lt;")))
    .join("")
const docs = html(
  "Getting started",
  `@font-face{font-family:Plex;src:url(/fonts/ibm-plex-sans-latin.woff2) format("woff2");font-weight:100 700}@font-face{font-family:JB;src:url("/fonts/jetbrains-mono-latin.woff2") format("woff2");font-weight:100 800}@font-face{font-family:Plex;src:url(/fonts/none.woff2);unicode-range:U+0400-04FF}
body{font-family:Plex,serif;font-size:16px;line-height:1.7;background:var(--card)}header{position:sticky;top:0;z-index:9;height:54px;display:flex;align-items:center;gap:20px;padding:0 24px;border-bottom:1px solid var(--line);background:color-mix(in srgb,var(--card) 80%,transparent);backdrop-filter:blur(8px)}header kbd{margin-left:auto}
.cols{display:grid;grid-template-columns:220px minmax(0,1fr) 180px;gap:32px;max-width:1240px;margin:auto;padding:0 24px}.side{position:sticky;top:54px;align-self:start;padding-top:24px;font-size:14px}.side li{margin:4px 0}article{padding:24px 0 200px}h1{font-size:34px;line-height:1.2}h2{border-bottom:1px solid var(--line);padding-bottom:6px;margin-top:40px}h2::before{content:"#";color:var(--brand);margin-right:8px}
code,kbd,pre{font-family:JB,monospace;font-size:.86em}p code,li code{background:color-mix(in srgb,var(--ink) 9%,transparent);border-radius:5px;padding:2px 6px}kbd{border:1px solid var(--line);border-bottom-width:2px;border-radius:5px;padding:1px 6px}pre{background:#10151c;color:#d6deea;border-radius:10px;padding:16px;overflow:auto;counter-reset:line;tab-size:4}pre .l{counter-increment:line;display:block;min-height:1.6em}pre .l::before{content:counter(line);display:inline-block;width:2ch;margin-right:18px;color:#5d6c80;text-align:right}.k{color:#ff8b7b}.s{color:#9fd98b}
blockquote{margin:20px 0;padding:10px 16px;border-left:4px solid var(--brand);background:color-mix(in srgb,var(--brand) 9%,transparent)}ol li::marker{color:var(--brand);font-weight:700}a[href^=http]::after{content:" ↗";font-size:.8em}ul.check{list-style:none;padding:0}ul.check li{padding-left:26px;position:relative}ul.check li::before{content:"✓";position:absolute;left:4px;color:var(--good);font-weight:700}
@media(max-width:800px){.cols{grid-template-columns:minmax(0,1fr)}.side{display:none}}`,
  `<header><b>Handbook</b><a href="#">Guide</a><a href="#">API</a><kbd>⌘ K</kbd></header><div class="cols"><nav class="side"><ul>${["Install", "Configure", "Deploy", "Upgrade"].map((x) => `<li><a href="#">${x}</a></li>`).join("")}</ul></nav><article><h1>Getting started with a very small server</h1>${[1, 2, 3]
    .map((n) => `<h2 id="h${n}">Step ${n}</h2><p>${LOREM} Read <a href="https://example.com">the longer story</a> or run <code>bun run start --port ${3000 + n}</code> first, and <em>keep the <strong>terminal</strong> open</em> while it <u>warms up</u>.</p><pre id="code${n}">${CODE.split("\n").map((l) => `<span class="l">${lit(l)}</span>`).join("")}</pre><ol start="${n * 4}"><li>Open the page and wait for the light to turn green.</li><li>Press <kbd>Enter</kbd> twice.<ul><li>Nested, with a circle</li><li>And another one</li></ul></li><li>${LOREM}</li></ol><blockquote>Nothing here is sent anywhere.</blockquote><ul class="check"><li>Works offline</li><li>No account</li></ul>`)
    .join("")}</article><nav class="side">On this page<ul><li>Step 1</li><li>Step 2</li></ul></nav></div>`,
)

const shadow = html(
  "Components",
  "main{padding:24px;display:grid;gap:16px;max-width:900px;margin:auto}x-card{display:block}x-card:nth-child(even){--tone:#c2569b}",
  `<main>${range(6).map((i) => `<x-card id="x${i}"><span slot="title">Component ${i + 1}</span><p>${LOREM}</p><x-badge n="${i}"></x-badge></x-card>`).join("")}</main><script>
const sheet=new CSSStyleSheet();sheet.replaceSync(":host{--t:var(--tone,#2f6fed)}.box{border:1px solid var(--t);border-radius:12px;overflow:hidden;background:var(--card)}header{background:var(--t);color:#fff;padding:8px 14px;font-weight:600;display:flex;justify-content:space-between}.body{padding:4px 14px 12px}::slotted(p){color:var(--soft);margin:8px 0}.dot::after{content:'●';color:#fff8}");
customElements.define("x-card",class extends HTMLElement{constructor(){super();const r=this.attachShadow({mode:"open"});r.adoptedStyleSheets=[sheet];r.innerHTML='<div class="box"><header><slot name="title"></slot><span class="dot"></span></header><div class="body"><slot></slot></div></div>'}});
customElements.define("x-badge",class extends HTMLElement{connectedCallback(){const r=this.attachShadow({mode:"open"});r.innerHTML='<style>span{display:inline-flex;gap:6px;border-radius:99px;background:#12805c;color:#fff;padding:2px 10px;font-size:12px}</style><span>build <b>'+this.getAttribute("n")+'</b></span>'}});
</script>`,
)

const svg = html(
  "Diagram",
  `main{padding:20px}svg.big{width:100%;height:auto;background:var(--card);border:1px solid var(--line);border-radius:12px}.node rect{fill:var(--card);stroke:var(--brand);stroke-width:2}.node:nth-child(3) rect{fill:url(#fade)}.node text{fill:var(--ink);font:600 15px sans-serif;text-anchor:middle}.edge{fill:none;stroke:var(--soft);stroke-width:1.6;marker-end:url(#tip)}.ico{width:28px;height:28px;color:var(--brand);fill:currentColor;margin-right:8px}.spin{transform-origin:640px 330px;transform:rotate(20deg)}`,
  `<svg style="display:none"><symbol id="star" viewBox="0 0 24 24"><path d="m12 2 3 7 7 .6-5.300 4.700L18.500 22 12 17.800 5.500 22l1.800-7.700L2 9.600 9 9z"/></symbol></svg>
<main><p>${range(5).map((i) => `<svg class="ico" style="color:hsl(${i * 60} 70% 50%)"><use href="#star"/></svg>`).join("")}<svg class="ico"><use href="/sprite.svg#moon"/></svg></p>
<svg class="big" id="map" viewBox="0 0 900 460"><defs><linearGradient id="fade" x2="1" y2="1"><stop offset="0" stop-color="#2f6fed" stop-opacity=".5"/><stop offset="1" stop-color="#e0662f" stop-opacity=".6"/></linearGradient><marker id="tip" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0 10 5 0 10z" fill="#8a94a3"/></marker><filter id="glow"><feGaussianBlur stdDeviation="4"/></filter><clipPath id="round"><circle cx="760" cy="330" r="60"/></clipPath><pattern id="dots" width="12" height="12" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="2" fill="#8a4df0"/></pattern></defs>
${range(6).map((i) => `<g class="node" transform="translate(${60 + (i % 3) * 290} ${40 + Math.floor(i / 3) * 150})"><rect width="200" height="74" rx="12"/><text x="100" y="43">Service ${i + 1}</text></g>`).join("")}
<path class="edge" d="M260 77H345"/><path class="edge" d="M550 77H635"/><path class="edge" d="M160 114C160 160 160 150 160 186"/><circle cx="450" cy="360" r="42" fill="#e0662f" filter="url(#glow)"/><rect x="690" y="270" width="150" height="120" fill="url(#dots)" clip-path="url(#round)"/><g class="spin"><rect x="600" y="300" width="80" height="60" fill="#12805c" opacity=".7"/></g>
<foreignObject x="60" y="330" width="240" height="100"><div xmlns="http://www.w3.org/1999/xhtml" style="font:14px sans-serif;border:1px dashed #8a4df0;padding:8px;border-radius:8px">HTML inside the drawing, which <b>wraps</b> by itself over lines.</div></foreignObject><image href="/shot.svg" x="330" y="300" width="60" height="60"/></svg><p>${LOREM}</p></main>`,
)

const media = (other: string) =>
  html(
    "Gallery",
    `main{padding:20px;max-width:1100px;margin:auto}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px}figure{margin:0;background:var(--card);border-radius:10px;overflow:hidden;border:1px solid var(--line)}img,video{display:block;width:100%;height:140px;object-fit:cover}figcaption{padding:8px 10px;font-size:13px;color:var(--soft)}.fit{object-fit:contain;background:#8882}`,
    `<main><h2>Gallery</h2><div class="grid"><figure><img src="/photo.png"><figcaption>Own picture</figcaption></figure><figure><img class="fit" src="/photo.png"><figcaption>Contained</figcaption></figure><figure><img src="${other}/open.png"><figcaption>Another site, allowed</figcaption></figure><figure><img id="closed" src="${other}/closed.png"><figcaption>Another site, not readable</figcaption></figure><figure><img src="/shot.svg"><figcaption>A drawing</figcaption></figure><figure><img src="/none.png" alt="A missing picture"><figcaption>Missing</figcaption></figure></div>
<h2>Video</h2><video id="v" src="/clip.mp4" muted style="width:640px;max-width:100%;height:360px;border-radius:14px"></video><p>${LOREM}</p></main><script>v.currentTime=6</script>`,
  )

const FIELD = (label: string, inner: string) => `<tr><td align="right">${label}</td><td>${inner}</td></tr>`
const router = html(
  "Router",
  "body{overflow:hidden}.top{height:60px;background:linear-gradient(#3b6ea5,#1f4b7d);color:#fff;font:bold 20px/60px Verdana,sans-serif;padding:0 16px}iframe{border:0;display:block}.f{display:flex;height:calc(100vh - 60px)}#menu{width:190px;border-right:2px solid #8aa}#main{flex:1;min-width:0}",
  `<div class="top">Home Gateway</div><div class="f"><iframe id="menu" src="/router/menu"></iframe><iframe id="main" src="/router/main"></iframe></div>`,
)
const routerMenu = `<!doctype html><style>body{background:#e8eef4;font:13px Verdana;margin:8px}a{color:#123b66}li{margin:7px 0}</style><ul>${["Status", "Wireless", "LAN", "Port forwarding", "Firewall", "Reboot"].map((x) => `<li><a href="#">${x}</a></li>`).join("")}</ul>`
const routerMain = `<!doctype html><style>body{background:#fff;color:#000;font:13px Verdana;margin:14px}fieldset{margin-bottom:14px}table.p td{padding:4px 6px}</style><h3>Wireless</h3><form><fieldset><legend>Network</legend><table class="p">${FIELD("Name", '<input value="Upstairs">')}${FIELD("Password", '<input type="password" value="hunter22">')}${FIELD("Channel", "<select><option>Auto<option selected>11</select>")}${FIELD("Hidden", '<input type="checkbox"> <input type="checkbox" checked>')}${FIELD("Mode", '<input type="radio" name="m" checked> b/g <input type="radio" name="m"> n')}</table></fieldset><input type="submit" value="Apply"> <button type="button">Cancel</button></form><table border="1" cellpadding="4"><tr bgcolor="#ccddee"><th>Client<th>Address<th>Signal</tr>${range(14).map((i) => `<tr><td>device-${i}<td>192.168.1.${20 + i}<td>-${40 + i} dBm`).join("")}</table>`

const rtl = html(
  "لوحة",
  `body{font-size:17px}main{max-width:860px;margin:auto;padding:24px}.card{background:var(--card);border-right:5px solid var(--brand);border-radius:0 0 10px 10px;padding:14px 18px;margin:14px 0}.row{display:flex;justify-content:space-between}q{color:var(--brand)}`,
  `<main><h1>تقرير الأسبوع</h1>${range(5).map((i) => `<div class="card" id="k${i}"><div class="row"><b>المشروع ${i + 1}</b><span>12:0${i} AM</span></div><p>انتهى البناء في 4 دقائق و12 ثانية، والإصدار <code>v2.${i}.1</code> جاهز الآن للنشر على Server ${i} (EU-West) بعد المراجعة الأخيرة من الفريق.</p><ul><li>أول بند</li><li>بند آخر with English words داخل السطر</li></ul><ol><li>واحد</li><li>اثنان</li></ol></div>`).join("")}<p lang="he">שלום עולם, זה מבחן של 123 מספרים ו-English באותה שורה ארוכה מספיק כדי להישבר לשתי שורות בטלפון.</p></main>`,
  'dir="rtl"',
)

const effects = html(
  "Effects",
  `main{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:22px;padding:24px}.t{height:120px;border-radius:12px;background:linear-gradient(135deg,#2f6fed,#e0662f);color:#fff;padding:10px;font-weight:600}`,
  `<main>${[
    ["blur", "filter:blur(3px)"],
    ["hue", "filter:hue-rotate(90deg) saturate(1.6)"],
    ["drop", "filter:drop-shadow(0 8px 6px #0008)"],
    ["circle", "clip-path:circle(45%)"],
    ["polygon", "clip-path:polygon(50% 0,100% 40%,80% 100%,20% 100%,0 40%)"],
    ["rotate", "transform:rotate(12deg)"],
    ["rotate prop", "rotate:-8deg;scale:.9;translate:6px 4px"],
    ["skew", "transform:skew(12deg,4deg)"],
    ["mask", "mask-image:linear-gradient(#000 40%,transparent)"],
    ["conic", "background:conic-gradient(red,gold,lime,cyan,blue,magenta,red)"],
    ["radial", "background:radial-gradient(circle at 30% 30%,#fff,#8a4df0 60%)"],
    ["repeat", "background:repeating-linear-gradient(45deg,#333 0 10px,#666 10px 20px)"],
    ["inset", "box-shadow:inset 0 0 24px #000a,0 0 0 4px #12b5a6"],
    ["ring", "background:none;color:#888;box-shadow:0 0 0 3px #12b5a6,0 12px 14px #0009"],
    ["tilt 3D", "transform:perspective(400px) rotateY(35deg)"],
  ]
    .map(([name, css]) => `<div class="t" style="${css}">${name}</div>`)
    .join("")}
<div class="t" style="position:relative">under<div style="position:absolute;inset:30px 10px 10px;backdrop-filter:blur(6px);background:#fff3;border:1px solid #fff8;border-radius:8px;padding:6px">glass</div></div>
<div class="t" style="position:relative;isolation:isolate">base<div style="position:absolute;inset:20px;background:#ff0;mix-blend-mode:difference"></div></div>
<div class="t" style="perspective:600px;background:none;padding:0"><div style="transform-style:preserve-3d;transform:rotateY(180deg);height:100%;position:relative"><div style="position:absolute;inset:0;background:#c23b3b;backface-visibility:hidden">front</div><div style="position:absolute;inset:0;background:#12805c;transform:rotateY(180deg);backface-visibility:hidden;padding:10px">back of the card</div></div></div>
<div class="t" style="position:relative;z-index:0;overflow:hidden"><div style="position:absolute;z-index:-1;inset:0;background:#17202b"></div>layer<div style="position:absolute;right:-20px;bottom:-20px;width:80px;height:80px;border-radius:50%;background:#e0a92f"></div></div></main><p style="padding:24px">${LOREM}</p>`,
)

const forms = html(
  "Settings",
  `main{max-width:760px;margin:auto;padding:20px}label{display:block;margin:14px 0 4px;font-weight:600}.in{width:100%;padding:9px 12px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--ink);font:inherit}.in::placeholder{color:#d0662f;font-style:italic}.sw{appearance:none;width:40px;height:22px;border-radius:99px;background:var(--good);position:relative;margin:0}.sw::before{content:"";position:absolute;width:16px;height:16px;border-radius:50%;background:#fff;top:3px;left:21px}.row{display:flex;gap:14px;align-items:center;flex-wrap:wrap}.ck{accent-color:#8a4df0;width:20px;height:20px}`,
  `<main><h2>Settings</h2><label>Name</label><input class="in" id="name"><label>Mail</label><input class="in" type="email" placeholder="you@example.com"><label>Secret</label><input class="in" type="password" value="hunter22"><label>Notes</label><textarea class="in" id="notes" rows="4"></textarea><label>Region</label><select class="in"><option>Europe<option selected>Asia Pacific</select>
<div class="row" style="margin-top:18px"><input type="checkbox" class="sw" checked><input type="checkbox" class="ck" checked><input type="checkbox" class="ck"><input type="radio" checked><input type="radio"><input type="range" value="70"><input type="number" value="42"><input type="date" value="2026-12-30"><input type="color" value="#2f6fed"><progress value=".6"></progress><meter value=".4"></meter></div>
<div class="row" style="margin-top:18px"><input value="plain input"><button>Plain button</button><input type="submit" value="Send"><select size="3"><option>One<option selected>Two<option>Three</select><textarea>plain area</textarea><input type="file"><button disabled>Off</button></div><details open><summary>More</summary>Opened text</details><details><summary>Closed</summary>Hidden text</details></main><script>document.getElementById("name").value="Typed later";notes.value=${JSON.stringify(range(12).map((i) => `Line ${i + 1} of the notes, typed by hand.`).join("\n"))};notes.scrollTop=90</script>`,
)

const text = html(
  "Reading",
  `main{max-width:1000px;margin:auto;padding:20px}.one{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;width:260px;border:1px solid var(--line);padding:4px 8px}.clamp{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;width:300px;margin:10px 0}.just{text-align:justify;hyphens:auto}.cols{columns:2;column-gap:28px;column-rule:1px solid var(--line)}.drop::first-letter{font-size:3.2em;float:left;line-height:.9;margin-right:8px;color:var(--brand);font-weight:700}.mark{background:#ffe27a;color:#222;padding:1px 4px;border-radius:4px;box-decoration-break:clone}.box{border:2px solid var(--brand);border-radius:8px;padding:2px 6px}.grad{background:linear-gradient(90deg,#2f6fed,#e0662f);-webkit-background-clip:text;background-clip:text;color:transparent;font-size:34px;font-weight:800;line-height:1.2}.v{writing-mode:vertical-rl;height:150px;float:right;margin-left:16px}`,
  `<main><h1 class="grad">A headline drawn with a gradient that runs over more lines on a phone</h1><div class="v" lang="ja">縦書きの文章です。春はあけぼの。</div><p class="drop">${LOREM} ${LOREM}</p><div class="one">A single line that is much too long for its box</div><div class="one"><b>Bold</b> then <a href="#">a link that is cut</a> off</div><div class="clamp">${LOREM}</div><p class="just">${LOREM} ${LOREM}</p>
<p>Inline <span class="mark">highlighted words that wrap onto the next line because they are long enough to do so on every width we look at, so there</span> and <span class="box">boxed words that also wrap over lines when the window is small</span>. H<sub>2</sub>O, x<sup>2</sup>, <s>gone</s>, <span style="text-decoration:underline wavy red">wavy</span>, <span style="letter-spacing:3px;text-transform:uppercase">spaced</span>, <span style="text-shadow:2px 2px 3px #0008">shadow</span>.</p><div class="cols"><p>${LOREM}</p><p>${LOREM}</p><p>${LOREM}</p></div>
<p lang="zh">构建在四分钟内完成，比上一次快了十二秒。自周二以来一直失败的检查现在都通过了，可以合并。🎉 👩‍💻 é ñ</p><p lang="ko">빌드가 4분 만에 끝났습니다.</p><pre>  two  spaces\tand a tab\n\tindented</pre></main>`,
)

const layers = html(
  "Layers",
  `.bar{position:fixed;left:0;right:0;top:0;height:50px;background:var(--brand);color:#fff;padding:12px 20px;z-index:5}.foot{position:fixed;left:0;right:0;bottom:0;height:44px;background:var(--card);border-top:1px solid var(--line);padding:10px 20px}.toast{position:fixed;right:20px;bottom:64px;background:#17202b;color:#fff;border-radius:10px;padding:12px 16px;box-shadow:0 10px 30px #0006;transform:translateX(0)}main{padding:70px 20px 1400px;max-width:760px;margin:auto}.clip{height:90px;overflow:hidden;border:1px solid var(--line);margin:12px 0;border-radius:10px}.esc{position:absolute;margin:20px 0 0 340px;background:#e0a92f;color:#222;padding:8px;border-radius:6px}dialog{border:1px solid var(--line);border-radius:14px;padding:20px;width:320px;background:var(--card);color:inherit}dialog::backdrop{background:#0008;backdrop-filter:blur(2px)}`,
  `<div class="bar">Fixed bar</div><main>${range(12).map((i) => `<p>${i + 1}. ${LOREM}</p>${i === 1 ? '<div class="clip">Clips what is inside<div class="esc">Escapes the box</div><p style="font-size:40px">Large text that is cut</p></div>' : ""}`).join("")}<div style="overflow:hidden;height:20px"><div class="toast">Saved. A toast deep in the page</div></div></main><div class="foot">Fixed footer</div><dialog id="d"><h3>Delete this run?</h3><p>It cannot be undone.</p><button>Keep</button></dialog><script>if(location.search==="?open")d.showModal()</script>`,
)

const webgl = html(
  "Scene",
  "main{padding:20px}canvas{display:block;margin:12px 0;border-radius:10px}",
  `<main><h2>A 3D scene</h2><canvas id="moving" width="400" height="200"></canvas><canvas id="still" width="400" height="200"></canvas><p>${LOREM}</p></main><script>
const paint=(c,t)=>{const g=c.getContext("webgl");g.enable(g.SCISSOR_TEST);for(let i=0;i<8;i++){g.scissor(i*50,0,50,200);g.clearColor(i/8,.4,1-i/8,1);g.clear(g.COLOR_BUFFER_BIT)}};
paint(still);const go=()=>{paint(moving);requestAnimationFrame(go)};go()</script>`,
)

export interface Kind {
  readonly name: string
  readonly path: string
  readonly scroll: number
  readonly gaps?: readonly string[]
}

export const KINDS: readonly Kind[] = [
  { name: "app", path: "/app", scroll: 180 },
  { name: "dashboard", path: "/dashboard", scroll: 60 },
  { name: "table", path: "/table", scroll: 6200 },
  { name: "pane", path: "/pane", scroll: 0 },
  { name: "docs", path: "/docs", scroll: 420 },
  { name: "shadow", path: "/shadow", scroll: 90 },
  { name: "svg", path: "/svg", scroll: 20 },
  { name: "media", path: "/media", scroll: 0, gaps: ["image"] },
  { name: "router", path: "/router", scroll: 0 },
  { name: "rtl", path: "/rtl", scroll: 120 },
  { name: "effects", path: "/effects", scroll: 0, gaps: ["tilt"] },
  { name: "forms", path: "/forms", scroll: 40 },
  { name: "text", path: "/text", scroll: 0 },
  { name: "layers", path: "/layers", scroll: 130 },
  { name: "dialog", path: "/layers?open", scroll: 0 },
  { name: "webgl", path: "/webgl", scroll: 0, gaps: ["canvas"] },
  ...Object.entries(SLIPS).map(([name, { scroll = 0 }]) => ({ name, path: `/${name}`, scroll })),
]

const PHOTO = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420"><defs><linearGradient id="g" x2="0" y2="1"><stop offset="0" stop-color="#f7b267"/><stop offset="1" stop-color="#5b3b8c"/></linearGradient></defs><rect width="640" height="420" fill="url(#g)"/><circle cx="470" cy="130" r="56" fill="#fff3c4"/><path d="M0 420 170 190l110 130 120-170 240 270z" fill="#1c1c3c"/></svg>`
const SPRITE = `<svg xmlns="http://www.w3.org/2000/svg"><symbol id="moon" viewBox="0 0 24 24"><path d="M20 14A9 9 0 1 1 10 4a7 7 0 0 0 10 10z"/></symbol></svg>`

export function kindSite(photo: Uint8Array) {
  const png = (open: boolean) => new Response(photo as Uint8Array<ArrayBuffer>, { headers: { "Content-Type": "image/png", ...(open ? { "Access-Control-Allow-Origin": "*" } : {}) } })
  const other = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => png(new URL(req.url).pathname === "/open.png") })
  const pages: Record<string, string> = { "/app": app, "/dashboard": dashboard, "/table": table, "/pane": pane, "/docs": docs, "/shadow": shadow, "/svg": svg, "/media": media(`http://127.0.0.1:${other.port}`), "/router": router, "/router/menu": routerMenu, "/router/main": routerMain, "/rtl": rtl, "/effects": effects, "/forms": forms, "/text": text, "/layers": layers, "/webgl": webgl }
  for (const [name, { style, body }] of Object.entries(SLIPS)) pages[`/${name}`] = html(name, style, body)
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const { pathname } = new URL(req.url)
      const page = pages[pathname]
      if (page) return new Response(page, { headers: { "Content-Type": "text/html; charset=utf-8" } })
      if (pathname === "/photo.png") return png(false)
      if (pathname === "/shot.svg" || pathname === "/photo.svg") return new Response(PHOTO, { headers: { "Content-Type": "image/svg+xml" } })
      if (pathname === "/sprite.svg") return new Response(SPRITE, { headers: { "Content-Type": "image/svg+xml" } })
      if (pathname === "/clip.mp4") {
        const file = Bun.file(join(REPO, "docs/assets/kanban.mp4"))
        const [, from, to] = /bytes=(\d+)-(\d*)/.exec(req.headers.get("range") ?? "") ?? []
        if (from === undefined) return new Response(file, { headers: { "Accept-Ranges": "bytes" } })
        const end = to ? Number(to) : file.size - 1
        return new Response(file.slice(Number(from), end + 1), { status: 206, headers: { "Content-Range": `bytes ${from}-${end}/${file.size}`, "Content-Type": "video/mp4" } })
      }
      const font = /^\/fonts\/([\w-]+\.woff2)$/.exec(pathname)?.[1]
      const file = font && Bun.file(join(FONTS, font))
      if (file && (await file.exists())) return new Response(file, { headers: { "Content-Type": "font/woff2" } })
      return new Response("none", { status: 404 })
    },
  })
  return { at: (path: string) => `http://127.0.0.1:${server.port}${path}`, port: server.port as number, stop: () => Promise.all([server.stop(true), other.stop(true)]) }
}
