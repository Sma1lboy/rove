const WORDS = [
  "The model reads one example and makes a guess.",
  "The guess is compared with the answer it should have given.",
  "The gap between the two is a single number, the loss.",
  "A smaller loss means the guess was closer.",
  "Each weight is moved a little in the direction that lowers it.",
]
const section = (n: number) => `<section id="s${n}"><h2 id="h${n}">Step ${n}. ${WORDS[n % 5]!.split(" ").slice(0, 4).join(" ")}</h2>
${WORDS.map((words, i) => `<p id="p${n}-${i}">${words} ${WORDS[(n + i) % 5]}</p>`).join("")}</section>`

const STYLE = `<style>
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;font:16px/1.7 system-ui,sans-serif;color:#1d2733;background:#fff}
header{position:sticky;top:0;height:56px;padding:14px 32px;background:#fff;border-bottom:1px solid #dde3ea;z-index:5;font-weight:600;color:#2456a6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
main{max-width:760px;margin:0 auto;padding:16px 32px 400px}h2{font-size:22px;margin:36px 0 8px}
#log{height:240px;overflow:auto;border:1px solid #b9c7da;border-radius:6px;background:#f4f7fb;margin:24px 0}#log p{margin:0;padding:6px 14px;height:40px}
iframe{width:100%;height:120px;border:1px solid #dde3ea}
${process.env.ROVE_MARKUP_BAR ? "html::-webkit-scrollbar{width:15px;background:#eee}html::-webkit-scrollbar-thumb{background:#888}" : ""}
</style>`

const HEAD = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Loss and learning rate</title>${STYLE}`

const LESSON = `${HEAD}<header id="top">Lesson 5 of 9 · Loss and learning rate</header><main>
<p><a id="link" href="/other">Go to the next lesson, which is about choosing a learning rate that is neither too small nor too large</a></p>
${section(1)}<div id="log">${Array.from({ length: 60 }, (_, i) => `<p id="l${i}">run ${i + 1}: loss ${(9 / (i + 1)).toFixed(3)}</p>`).join("")}</div>
<iframe id="inner" srcdoc="<p>an embedded chart</p>"></iframe>
${Array.from({ length: 11 }, (_, i) => section(i + 2)).join("")}</main>
<script>window.keys=[];window.clicks=0;addEventListener("keydown",(e)=>keys.push(e.key));document.addEventListener("click",()=>clicks++)</script>`

const MOVING = LESSON.replace(
  '<section id="s6">',
  '<style>@keyframes run{to{background-position:-200% 0}}#run{height:12px;margin:12px 0;background:linear-gradient(90deg,#7a3fb0 30%,#dde3ea 30%);background-size:200% 100%;animation:run 1s linear infinite}</style><div id="run"></div><section id="s6">',
)

const WIDE = LESSON.replace(
  '<section id="s6">',
  '<div id="wide" style="overflow:auto;border:1px solid #b9c7da"><p style="width:1400px;height:120px;margin:0;padding:8px">A table that is wider than the page and scrolls sideways.</p></div><section id="s6">',
)

const LATE = LESSON.replace(
  "</main>",
  '</main><div id="up" hidden style="position:fixed;right:24px;bottom:24px;width:48px;height:48px;border-radius:24px;background:#0a7d4f"></div><script>addEventListener("scroll",()=>{up.hidden=scrollY<(window.late??1e9)})</script>',
)

const SCENE = LESSON.replace(
  '<section id="s3">',
  '<canvas id="gl" width="300" height="160" style="display:block"></canvas><script>{const g=gl.getContext("webgl");g.clearColor(.04,.49,.31,1);g.clear(g.COLOR_BUFFER_BIT)}</script><section id="s3">',
)

const APP = `${HEAD}<style>html,body{height:100%;overflow:hidden}#pane{height:calc(100% - 56px);overflow:auto}#pane::-webkit-scrollbar{width:15px;background:#eee}#pane::-webkit-scrollbar-thumb{background:#888}</style>
<header id="top">A page that scrolls inside itself</header><div id="pane"><main>${Array.from({ length: 9 }, (_, i) => section(i + 1)).join("")}</main></div>`

const DIALOG = `${HEAD}<main>${section(1)}${section(2)}</main><dialog id="ask" style="width:360px;padding:24px"><h2 id="q">Delete this run?</h2><p>It cannot be undone.</p></dialog><script>ask.showModal()</script>`

export const lesson = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch(req) {
    const { pathname } = new URL(req.url)
    const body = { "/app": APP, "/dialog": DIALOG, "/moving": MOVING, "/wide": WIDE, "/late": LATE, "/scene": SCENE }[pathname] ?? LESSON
    return new Response(body, {
      headers: { "Content-Type": "text/html", "Content-Security-Policy": "style-src 'unsafe-inline'; script-src 'unsafe-inline'" },
    })
  },
})
export const lessonAt = (path: string) => `http://localhost:${lesson.port}${path}`
