import { createHash } from "node:crypto"
import { cpSync, existsSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { relayHeadersFile } from "rove-bridge/web-static"
import { build } from "vite"
import { relayClientUrl } from "./relay-client-urls.ts"
import { relayLanguages } from "./relay-languages.ts"
import { buildRelayStart } from "./relay-start.ts"

const staged = process.argv[2]
const out = staged ?? "dist"
if (existsSync(`${out}/build.json`))
  process.env.ROVE_WEB_BUILD = JSON.parse(readFileSync(`${out}/build.json`, "utf8")).id

await build({
  base: "/relay-client/",
  logLevel: "warn",
  plugins: [relayLanguages],
  experimental: { renderBuiltUrl: relayClientUrl },
  build: { outDir: `${out}/relay-client`, emptyOutDir: true, rolldownOptions: { output: { codeSplitting: false } } },
})

const client = `${out}/relay-client`
const shared = readdirSync(`${client}/assets`).filter(
  (f) =>
    existsSync(`${out}/assets/${f}`) &&
    readFileSync(`${out}/assets/${f}`).equals(readFileSync(`${client}/assets/${f}`)),
)
for (const f of shared) rmSync(`${client}/assets/${f}`)
for (const f of ["index.html", ...readdirSync(`${client}/assets`).map((a) => `assets/${a}`)]) {
  if (!/\.(html|js|css)$/.test(f)) continue
  const text = readFileSync(`${client}/${f}`, "utf8")
  const next = shared.reduce((t, a) => t.replaceAll(`/relay-client/assets/${a}`, `/assets/${a}`), text)
  if (next !== text) writeFileSync(`${client}/${f}`, next)
}

await buildRelayStart(out)

const withoutTerminalAppStrings: Bun.BunPlugin = {
  name: "without-terminal-app-strings",
  setup(shell) {
    shell.onLoad({ filter: /rove-core\/src\/i18n\/messages\/[^/]+\.ts$/ }, () => ({
      contents: "export const en = {}, zh = {}",
      loader: "ts",
    }))
  },
}
const built = await Bun.build({
  entrypoints: ["src/relay/relay-shell.ts"],
  target: "browser",
  minify: true,
  plugins: [withoutTerminalAppStrings],
})
if (!built.success) throw new AggregateError(built.logs, "relay shell build failed")
const js = (await built.outputs[0]?.text()) ?? ""
if (js.includes("</script")) throw new Error("relay shell bundle contains </script; it cannot be inlined")
const hash = createHash("sha256").update(js).digest("base64")
const csp = [
  "default-src 'none'",
  `script-src 'sha256-${hash}' blob:`,
  "style-src 'unsafe-inline'",
  "font-src blob: data:",
  "img-src 'self' data: blob:",
  "manifest-src 'self'",
  "media-src data: blob:",
  "connect-src 'self' ws: wss:",
  "worker-src 'self'",
  "frame-src 'self' https: blob:",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ")
const css = [
  ":root{--rs-paper:#141413;--rs-surface:#1a1917;--rs-line:#3a3835;--rs-ink:#eae7df;--rs-muted:#a9a39a;--rs-subtle:#9d9a95;--rs-accent:#cc785c;--rs-error:#ec6f74;--rs-hover:rgba(234,231,223,.07);color-scheme:dark}",
  "@media (prefers-color-scheme:light){:root{--rs-paper:#faf9f5;--rs-surface:#f0eee6;--rs-line:#d9d5cc;--rs-ink:#1a1917;--rs-muted:#5e5953;--rs-subtle:#66615a;--rs-accent:#b5532f;--rs-error:#ad2f36;--rs-hover:rgba(26,25,23,.07);color-scheme:light}}",
  "html,body{height:100%;margin:0}",
  'body{background:var(--rs-paper);color:var(--rs-ink);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;-webkit-font-smoothing:antialiased}',
  "#root{box-sizing:border-box;height:100%;overflow-y:auto;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)}",
  "#relay-splash{box-sizing:border-box;min-height:100%;display:grid;grid-template-rows:calc(50dvh - 11px - 24px - env(safe-area-inset-top)) auto 1fr;justify-items:center;padding:24px;text-align:center}",
  '#relay-logo{grid-row:2;font:700 22px/1 "JetBrains Mono","IBM Plex Mono","SF Mono",Menlo,Consolas,ui-monospace,monospace;letter-spacing:.02em;white-space:nowrap;user-select:none;-webkit-user-select:none}',
  "#relay-logo .b{color:var(--rs-accent)}",
  "#relay-logo .w i{display:inline-block;font-style:normal;animation:rs-hop 1.4s cubic-bezier(.3,0,.3,1) infinite}",
  "#relay-logo .w i:nth-child(2){animation-delay:.09s}#relay-logo .w i:nth-child(3){animation-delay:.18s}#relay-logo .w i:nth-child(4){animation-delay:.27s}",
  "#relay-logo[data-still] .w i{animation:none}",
  "@keyframes rs-hop{0%,36%,100%{transform:none}18%{transform:translateY(-6px)}}",
  "#relay-status .dots{display:inline-flex;gap:3px;margin-left:6px;vertical-align:middle}",
  "#relay-status .dots i{width:4px;height:4px;border-radius:50%;background:var(--rs-accent);animation:rs-dot 1s ease-in-out infinite}",
  "#relay-status .dots i:nth-child(2){animation-delay:.15s}#relay-status .dots i:nth-child(3){animation-delay:.3s}",
  "@keyframes rs-dot{0%,70%,100%{opacity:.3;transform:none}35%{opacity:1;transform:translateY(-3px)}}",
  "#relay-body{grid-row:3;align-self:start;display:flex;flex-direction:column;align-items:center;gap:14px;padding-top:16px;max-width:34ch}",
  "#relay-status{margin:0;font-size:13px;line-height:1.5;color:var(--rs-subtle);opacity:0;transition:opacity 200ms ease-out}",
  "#relay-status[data-visible]{opacity:1}",
  '#relay-status[data-tone="info"]{font-size:14px;color:var(--rs-muted)}',
  '#relay-status[data-tone="error"]{font-size:14px;color:var(--rs-error)}',
  '#relay-retry{font:500 13px/1 "JetBrains Mono","IBM Plex Mono","SF Mono",Menlo,Consolas,ui-monospace,monospace;color:var(--rs-ink);background:var(--rs-surface);border:1px solid var(--rs-line);border-radius:6px;padding:10px 18px;min-height:44px;cursor:pointer;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none;transition:transform 120ms ease-out}',
  "@media (min-resolution:2dppx){#relay-retry{border-width:.5px}}",
  "#relay-actions,#relay-computers{display:flex;flex-wrap:wrap;justify-content:center;gap:10px}",
  '#relay-verify{order:1;font:600 30px/1.2 "JetBrains Mono","IBM Plex Mono","SF Mono",Menlo,Consolas,ui-monospace,monospace;letter-spacing:.14em;color:var(--rs-ink);background:var(--rs-surface);border-radius:6px;padding:12px 22px;font-variant-numeric:tabular-nums}#relay-verify[hidden]{display:none}',
  "#relay-pair{display:flex;gap:10px;order:1}#relay-pair[hidden],#relay-computers[hidden]{display:none}#relay-computers{order:2}",
  '#relay-code{box-sizing:border-box;width:13ch;min-height:44px;padding:10px 12px;font:600 18px/1 "JetBrains Mono","IBM Plex Mono","SF Mono",Menlo,Consolas,ui-monospace,monospace;letter-spacing:.08em;text-align:center;text-transform:uppercase;color:var(--rs-ink);background:var(--rs-surface);border:1px solid var(--rs-line);border-radius:6px}',
  "#relay-code:focus-visible{outline:none;border-color:var(--rs-accent)}#relay-code::placeholder{color:var(--rs-subtle);opacity:.6}",
  '#relay-pair-go,#relay-computers button{font:500 13px/1 "JetBrains Mono","IBM Plex Mono","SF Mono",Menlo,Consolas,ui-monospace,monospace;border:1px solid var(--rs-line);border-radius:6px;padding:10px 18px;min-height:44px;cursor:pointer;-webkit-tap-highlight-color:transparent}',
  "#relay-pair-go{color:var(--rs-paper);background:var(--rs-accent);border-color:transparent}#relay-pair-go:hover{background:var(--rs-accent)}#relay-pair-go:disabled{opacity:.5;cursor:default}",
  "#relay-body button.ghost{background:transparent;color:var(--rs-muted)}",
  '#relay-switch,#relay-copy{font:500 13px/1 "JetBrains Mono","IBM Plex Mono","SF Mono",Menlo,Consolas,ui-monospace,monospace;border:1px solid var(--rs-line);border-radius:6px;padding:10px 18px;min-height:44px;cursor:pointer;-webkit-tap-highlight-color:transparent}',
  "#relay-body button[hidden],#relay-details[hidden]{display:none}",
  "#relay-body button:hover{background:var(--rs-hover)}",
  "#relay-body button:active{transform:scale(.97)}",
  "#relay-body button:focus-visible{outline:1px solid var(--rs-accent);outline-offset:2px}",
  "#relay-details{width:min(34ch,100%);text-align:left;font-size:13px;color:var(--rs-muted)}",
  "#relay-details summary{cursor:pointer;min-height:44px;display:flex;align-items:center;justify-content:center;list-style:none}",
  "#relay-details summary::-webkit-details-marker{display:none}",
  '#relay-detail-text{margin:0 0 10px;padding:10px;background:var(--rs-surface);border:1px solid var(--rs-line);border-radius:6px;white-space:pre-wrap;word-break:break-word;font:12px/1.5 "SF Mono",Menlo,ui-monospace,monospace;color:var(--rs-ink);user-select:text;-webkit-user-select:text}',
  "@media (prefers-reduced-motion:reduce){#relay-status,#relay-body button{transition:none}#relay-body button:active{transform:none}#relay-logo .w i,#relay-status .dots i{animation:none}}",
].join("")
const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" />
    <meta name="referrer" content="no-referrer" />
    <meta http-equiv="Content-Security-Policy" content="${csp}" />
    <title>rove</title>
    <link rel="icon" href="/favicon.png" type="image/png" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <link rel="manifest" href="/manifest.webmanifest" />
    <style>${css}</style>
  </head>
  <body>
    <div id="root"><main id="relay-splash"><div id="relay-logo" role="img" aria-label="rove"><span class="b" aria-hidden="true">[</span> <span class="w" aria-hidden="true"><i>r</i><i>o</i><i>v</i><i>e</i></span> <span class="b" aria-hidden="true">]</span></div><div id="relay-body"><p id="relay-status" role="status" aria-live="polite"></p><output id="relay-verify" hidden></output><form id="relay-pair" hidden><input id="relay-code" type="text" inputmode="latin" autocapitalize="characters" autocomplete="off" spellcheck="false" maxlength="12" /><button id="relay-pair-go" type="submit"></button></form><div id="relay-computers" hidden></div><div id="relay-actions"><button id="relay-retry" type="button" hidden></button><button id="relay-switch" class="ghost" type="button" hidden></button></div><details id="relay-details" hidden><summary id="relay-details-label"></summary><pre id="relay-detail-text"></pre><button id="relay-copy" class="ghost" type="button"></button></details></div></main></div>
    <script type="module">${js}</script>
  </body>
</html>
`
cpSync("public", `${out}/relay`, { recursive: true })
writeFileSync(`${out}/relay/index.html`, html)
writeFileSync(`${out}/relay/_headers`, relayHeadersFile())
if (staged) {
  const old = `${staged}-old`
  rmSync(old, { recursive: true, force: true })
  if (existsSync("dist")) renameSync("dist", old)
  renameSync(staged, "dist")
  rmSync(old, { recursive: true, force: true })
}
console.log(`dist/relay/index.html ${(html.length / 1024).toFixed(1)} kB`)
