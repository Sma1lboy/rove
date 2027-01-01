import { createHash } from "node:crypto"
import { CATALOGS } from "@sma1lboy/rove-core/i18n/catalog.ts"
import { lookup } from "@sma1lboy/rove-core/i18n/lookup.ts"
import type { Site } from "@sma1lboy/rove-core/lib/pure/preview/lan-address.ts"
import { OPEN_PATH, PREVIEW_PASS_SCRIPT } from "@sma1lboy/rove-core/lib/pure/preview/preview-pass.ts"
import { buildLocalProxyShim } from "../local-proxy-shim.ts"
import type { PageEdit } from "./page-stream.ts"
import { COOKIE_PATH, type PreviewSite, TO_PATH, revisionName } from "./preview-gate.ts"

const UNHEARD_MS = 1_500
const LOCAL_HOST = String.raw`/^(localhost|(127|10|192\.168|172\.(1[6-9]|2\d|3[01]))\.[\d.]+|.+\.local)$/`

const ENTRY_SCRIPT = `(async function(){
  ${PREVIEW_PASS_SCRIPT}
  var go=function(){location.replace(location.origin+"${TO_PATH}#"+location.pathname+location.search+location.hash)};
  if(location.pathname==="${TO_PATH}"){
    var to=location.hash.slice(1);
    return location.replace(location.origin+(/^\\/(?!\\/)/.test(to)?to:"/"));
  }
  if(!document.referrer.endsWith("${TO_PATH}")&&await here()===204)return go();
  if(parent===window){document.getElementById("closed").hidden=false;return}
  addEventListener("message",async function(e){
    if(e.source!==parent||!e.data||e.data.type!=="rove.preview.ticket")return;
    await redeem(String(e.data.ticket));
    if(await here()===204){await dropWorkers();go()}
    else parent.postMessage({type:"rove.preview.refused"},e.origin);
  });
  parent.postMessage({type:"rove.preview.open"},"*");
})();`

const ENTRY_CSP = `default-src 'none'; connect-src 'self'; script-src 'sha256-${createHash("sha256").update(ENTRY_SCRIPT).digest("base64")}'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'`

export const framedBy = (roves: readonly string[]): string => `frame-ancestors 'self' ${roves.join(" ")}`.trim()

export function entryPage(req: Request, roves: readonly string[]): Response {
  const lang = /^zh\b/i.test(req.headers.get("accept-language") ?? "") ? "zh" : "en"
  const closed = lookup(CATALOGS[lang], "common.previewClosed") ?? ""
  return new Response(
    `<!doctype html><html lang="${lang}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Rove</title><style>:root{color-scheme:light dark}body{font:14px/1.5 system-ui;margin:24px}</style><p id="closed" hidden>${closed}</p><script>${ENTRY_SCRIPT}</script></html>`,
    {
      status: 401,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Referrer-Policy": "same-origin",
        "Content-Security-Policy": `${ENTRY_CSP}; ${framedBy(roves)}`,
      },
    },
  )
}

export const linkTo = (rove: string): string => `var ch=new MessageChannel(),follows=false,raw=false;
var leave=function(to,how,stays,tab){
  ch.port1.postMessage({leaves:to,how:how,stays:stays,tab:tab,at:location.pathname+location.search+location.hash});
  if(!follows)setTimeout(function(){if(!follows){raw=true;location.href=to}},${UNHEARD_MS});
};
ch.port1.onmessage=function(e){
  var d=e.data||{};
  if(d.follows)follows=true;
  if(typeof d.ticket==="string")fetch("${OPEN_PATH}",{method:"POST",body:d.ticket}).catch(function(){});
  if(typeof d.run==="string")new Function("rovePort",d.run)(ch.port1);
};
var elsewhere=function(to){return /^https?:$/.test(to.protocol)&&to.origin!==location.origin};
addEventListener("click",function(e){
  if(e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
  var a=e.composedPath().find(function(el){return el.tagName==="A"&&typeof el.href==="string"});
  if(!a||a.hasAttribute("download")||!elsewhere(a))return;
  var tab=a.target!==""&&!/^_(self|parent|top)$/i.test(a.target);
  if(tab&&!(follows&&e.isTrusted&&${LOCAL_HOST}.test(a.hostname)&&!document.getElementsByName(a.target).length))return;
  e.preventDefault();
  leave(a.href,"push",true,tab);
});
if(window.navigation)navigation.addEventListener("navigate",function(e){
  if(raw||!e.cancelable||e.formData||typeof e.downloadRequest==="string")return;
  var to=new URL(e.destination.url);
  if(!elsewhere(to))return;
  e.preventDefault();
  leave(to.href,e.navigationType,true);
});
parent.postMessage({type:"rove.preview.page"},${rove},[ch.port2]);`

const linkScript = (rove: string): string => `if(parent===window)return;
try{if(parent.document)return}catch(_){}
${linkTo(rove)}`

const cookiesByRequest = (
  own: string,
): string => `var kept=Object.getOwnPropertyDescriptor(Document.prototype,"cookie"),open=XMLHttpRequest.prototype.open,send=XMLHttpRequest.prototype.send,seen=null,text="";
var at=function(){var m=kept.get.call(document).match(/(?:^|; )${revisionName(own)}=([^;]*)/);return(m?m[1]:"")+" "+location.pathname};
var ask=function(method,body){try{var x=new XMLHttpRequest();open.call(x,method,"${COOKIE_PATH}?path="+encodeURIComponent(location.pathname),false);send.call(x,body);if(x.status===200){text=x.responseText;seen=at()}}catch(_){}};
Object.defineProperty(document,"cookie",{configurable:true,get:function(){if(at()!==seen)ask("GET");return text},set:function(v){ask("POST",String(v))}});`

export const FIND_OUTER = `var outer=null;
try{for(var w=window;w!==w.parent&&!outer;w=w.parent)outer=w.parent.roveJar?w.parent:null}catch(_){}`

const COOKIES_IN_OUTER = `Object.defineProperty(document,"cookie",{configurable:true,get:function(){return outer?outer.roveJar.read():""},set:function(v){if(outer)outer.roveJar.write(String(v),location.pathname)}});`

function ownAddress({ host, port, tls }: Site): string {
  const [here, there] = ["(?:localhost|127\\.0\\.0\\.1|\\[::1\\])", host.replaceAll(".", "\\.")]
  if (host === "localhost" && !tls) return `https?://${here}:${port}`
  const at = `${tls ? "https" : "http"}://${host === "localhost" ? here : there}`
  return port === (tls ? 443 : 80) ? `${at}(?::${port})?` : `${at}:${port}`
}

const pageScript = ({ own, rove }: PreviewSite, site: Site, relayed: boolean): string => `(function(){
var OWN=${JSON.stringify(own)},ROVE=${JSON.stringify(rove)},LOOP=new RegExp(${JSON.stringify(`^${ownAddress(site)}(?=[/?#]|$)`)},"i");
[["HTMLScriptElement","src"],["HTMLLinkElement","href"],["HTMLImageElement","src"],["HTMLAnchorElement","href"],["HTMLFormElement","action"],["HTMLIFrameElement","src"]].forEach(function(p){
  var proto=window[p[0]]&&window[p[0]].prototype,was=proto&&Object.getOwnPropertyDescriptor(proto,p[1]);
  if(was&&was.set)Object.defineProperty(proto,p[1],{configurable:true,enumerable:was.enumerable,get:was.get,set:function(v){was.set.call(this,typeof v==="string"?v.replace(LOOP,OWN):v)}});
});
${relayed ? `${FIND_OUTER}\n${COOKIES_IN_OUTER}` : cookiesByRequest(own)}
if("cookieStore" in window)Object.defineProperty(window,"cookieStore",{configurable:true,value:undefined});
${relayed ? `if(parent!==outer)return;\n${linkTo("OWN")}` : `${CALLS_ANOTHER_PORT}\n${linkScript("ROVE")}`}
})();`

const CALLS_ANOTHER_PORT = `var told=false,fetched=window.fetch,opens=XMLHttpRequest.prototype.open;
var failed=function(raw){
  var to=URL.parse?URL.parse(raw,location.href):new URL(raw,location.href);
  if(told||!to||to.origin===location.origin||LOOP.test(to.origin)||!/^(localhost|127\\.0\\.0\\.1|\\[::1\\])$/.test(to.hostname))return;
  fetched(to.origin,{mode:"no-cors",credentials:"omit"}).then(function(){told=true;parent.postMessage({type:"rove.preview.calls"},ROVE)},function(){});
};
window.fetch=function(input,init){return fetched.call(this,input,init).catch(function(e){if(e instanceof TypeError)failed(input&&input.url||String(input));throw e})};
XMLHttpRequest.prototype.open=function(method,url){this.addEventListener("error",function(){failed(String(url))});return opens.apply(this,arguments)};
addEventListener("error",function(e){var el=e.target;if(el instanceof HTMLScriptElement||el instanceof HTMLLinkElement)failed(el.src||el.href)},true);`

const POLICY_META =
  /<meta\b[^>]*(?:\bhttp-equiv\s*=\s*["']?content-security-policy|\bname\s*=\s*["']?referrer\b)[^>]*>/gi

const localLinks = (site: Site): RegExp =>
  new RegExp(`(\\s(?:src|href|action|formaction|poster)\\s*=\\s*["']?)${ownAddress(site)}(?=[/?#"'\\s>]|$)`, "gi")

const ROOTED_LINK = /(\s(?:src|href|action|formaction|poster)\s*=\s*["']?)(?=\/(?!\/))/gi

export function previewHtml(preview: PreviewSite, site: Site, relayed: boolean, far: boolean): PageEdit {
  const links = localLinks(site)
  return {
    script: `${buildLocalProxyShim({ port: site.port, host: site.host, relayed, far })}<script>${pageScript(preview, site, relayed)}</script>`,
    change: (html) => html.replace(POLICY_META, "").replace(links, `$1${preview.own}`),
  }
}

export function sealedHtml(grant: string, prefix: string, site: Site): PageEdit {
  const links = localLinks(site)
  const link = `<script>(function(){${linkScript("location.origin")}})();</script>`
  return {
    script: `${buildLocalProxyShim({ grant, port: site.port, host: site.host, relayed: false })}${link}`,
    change: (html) => html.replace(POLICY_META, "").replace(ROOTED_LINK, `$1${prefix}`).replace(links, `$1${prefix}`),
  }
}
