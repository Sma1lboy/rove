export const PROXY_MAX_RELAY_FRAME_BYTES = 512 * 1024

interface LocalProxyShimOptions {
  readonly grant?: string
  readonly port: number
  readonly host?: string
  readonly relayed: boolean
  readonly far?: boolean
}

const SHIM_MATCH_HELPERS = `function isLoop(h){return H?h===H:h==="localhost"||h==="127.0.0.1"||h==="[::1]"||h.endsWith(".localhost")}
function portOf(u){return Number(u.port||(u.protocol==="https:"||u.protocol==="wss:"?443:80))}
function matchLocal(raw){
  try{
    var u=new URL(raw,location.href);
    var same=u.origin===location.origin||(u.host===location.host&&(u.protocol==="ws:"||u.protocol==="wss:"));
    var loop=isLoop(u.hostname)&&portOf(u)===P;
    if(!same&&!loop)return null;
    var p=u.pathname||"/";
    if(p===PRE)p="/";
    else if(p.startsWith(PRE+"/"))p=p.slice(PRE.length)||"/";
    return{path:p+u.search,proxyPath:PRE+p+u.search,url:u.href};
  }catch(_){return null}
}
var hasSw=false;
try{hasSw=!!(PRE&&navigator.serviceWorker&&navigator.serviceWorker.controller)}catch(_){}
if(hasSw&&(location.pathname===PRE||location.pathname.startsWith(PRE+"/"))){
  var real=(location.pathname.slice(PRE.length)||"/")+location.search+location.hash;
  try{history.replaceState(history.state,"",real)}catch(_){}
}`

const SHIM_WEBSOCKET = `var OrigWS=window.WebSocket;
if(OrigWS){
  var RelayWS=function(url,protocols){
    var m=matchLocal(typeof url==="string"?url:String(url));
    if(!m)return protocols===undefined?new OrigWS(url):new OrigWS(url,protocols);
    var protoList=protocols===undefined?[]:Array.isArray(protocols)?protocols.map(String):[String(protocols)];
    if(!R){
      var scheme=location.protocol==="https:"?"wss://":"ws://";
      var target=scheme+location.host+m.proxyPath;
      return protoList.length?new OrigWS(target,protoList):new OrigWS(target);
    }
    var targetObj=typeof EventTarget==="function"?new EventTarget():null;
    var ws={
      CONNECTING:0,OPEN:1,CLOSING:2,CLOSED:3,
      readyState:0,bufferedAmount:0,extensions:"",protocol:"",binaryType:"blob",url:m.url,
      onopen:null,onmessage:null,onclose:null,onerror:null,
      addEventListener:function(t,fn,o){if(targetObj)targetObj.addEventListener(t,fn,o)},
      removeEventListener:function(t,fn,o){if(targetObj)targetObj.removeEventListener(t,fn,o)},
      dispatchEvent:function(ev){return targetObj?targetObj.dispatchEvent(ev):true},
      send:function(data){
        if(ws.readyState!==1)throw new DOMException("WebSocket is not open","InvalidStateError");
        if(typeof data==="string"){
          if(new TextEncoder().encode(data).byteLength>MAX)throw new RangeError("frame exceeds relay limit");
          ch.port1.postMessage({type:"send",text:data});
          return;
        }
        if(data instanceof Blob){
          if(data.size>MAX)throw new RangeError("frame exceeds relay limit");
          data.arrayBuffer().then(function(ab){ch.port1.postMessage({type:"send",bytes:ab},[ab])});
          return;
        }
        var view=ArrayBuffer.isView(data)?new Uint8Array(data.buffer,data.byteOffset,data.byteLength):new Uint8Array(data);
        if(view.byteLength>MAX)throw new RangeError("frame exceeds relay limit");
        var copy=view.slice().buffer;
        ch.port1.postMessage({type:"send",bytes:copy},[copy]);
      },
      close:function(code,reason){
        if(ws.readyState>=2)return;
        ws.readyState=2;
        ch.port1.postMessage({type:"close",code:code||1000,reason:reason||""});
      }
    };
    function emit(kind,ev){
      var h=ws["on"+kind];
      if(typeof h==="function")try{h.call(ws,ev)}catch(_){}
      ws.dispatchEvent(ev);
    }
    var ch=new MessageChannel();
    ch.port1.onmessage=function(ev){
      var d=ev.data||{};
      if(d.type==="open"){
        if(ws.readyState!==0)return;
        ws.readyState=1;
        ws.protocol=d.protocol||"";
        emit("open",new Event("open"));
      }else if(d.type==="message"){
        var payload=d.text!==undefined?d.text:ws.binaryType==="arraybuffer"?d.bytes:new Blob([d.bytes]);
        emit("message",new MessageEvent("message",{data:payload,origin:location.origin}));
      }else if(d.type==="error"){
        emit("error",new Event("error"));
      }else if(d.type==="close"){
        if(ws.readyState===3)return;
        ws.readyState=3;
        ch.port1.close();
        var ce=typeof CloseEvent==="function"?new CloseEvent("close",{code:d.code||1000,reason:d.reason||"",wasClean:d.code!==1006}):new Event("close");
        emit("close",ce);
      }
    };
    if(window.parent===window){
      setTimeout(function(){
        ws.readyState=3;
        emit("error",new Event("error"));
        var ce=typeof CloseEvent==="function"?new CloseEvent("close",{code:1006,reason:"detached tab",wasClean:false}):new Event("close");
        emit("close",ce);
      },0);
      return ws;
    }
    window.addEventListener("pagehide",function(){ch.port1.postMessage({type:"close",code:1001,reason:""})});
    window.parent.postMessage({type:"rove.proxyWsOpen",grant:G,path:m.path,protocols:protoList},"*",[ch.port2]);
    return ws;
  };
  RelayWS.CONNECTING=0;RelayWS.OPEN=1;RelayWS.CLOSING=2;RelayWS.CLOSED=3;
  RelayWS.prototype=OrigWS.prototype;
  window.WebSocket=RelayWS;
}`

const SHIM_SHARED_WORKER = `var OrigShared=window.SharedWorker;
if(R&&OrigShared){
  window.SharedWorker=function(url,options){
    var source="";
    if(/^blob:/.test(url))try{var x=new XMLHttpRequest();x.open("GET",url,false);x.send();source=x.responseText}catch(_){}
    if(!/\\bWebSocket\\b/.test(source))return new OrigShared(url,options);
    var worker=new EventTarget(),inside=new EventTarget(),line=new MessageChannel();
    worker.port=line.port1;
    new Function("self",source)(inside);
    inside.dispatchEvent(new MessageEvent("connect",{ports:[line.port2]}));
    return worker;
  };
  window.SharedWorker.prototype=OrigShared.prototype;
}`

const SHIM_HTTP_FALLBACK = `if((!R||FAR)&&!hasSw){
  var origFetch=window.fetch;
  if(origFetch){
    window.fetch=function(input,init){
      var raw=typeof input==="string"?input:input instanceof URL?input.href:input&&input.url;
      var m=raw?matchLocal(raw):null;
      if(!m)return origFetch.call(this,input,init);
      if(typeof input==="string"||input instanceof URL)return origFetch.call(this,m.proxyPath,init);
      return origFetch.call(this,new Request(m.proxyPath,input),init);
    };
  }
  var origOpen=XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open=function(method,url){
    var m=matchLocal(typeof url==="string"?url:String(url));
    var args=Array.prototype.slice.call(arguments);
    if(m)args[1]=m.proxyPath;
    return origOpen.apply(this,args);
  };
  var OrigES=window.EventSource;
  if(OrigES){
    var ProxyES=function(url,init){
      var m=matchLocal(typeof url==="string"?url:String(url));
      return init===undefined?new OrigES(m?m.proxyPath:url):new OrigES(m?m.proxyPath:url,init);
    };
    ProxyES.CONNECTING=0;ProxyES.OPEN=1;ProxyES.CLOSED=2;
    ProxyES.prototype=OrigES.prototype;
    window.EventSource=ProxyES;
  }
}`

const SHIM_NEW_TAB = `if(hasSw){
  var tabUrl=function(raw){
    try{
      var u=new URL(raw,document.baseURI);
      var m=u.origin===location.origin?matchLocal(u.href):null;
      return m?m.proxyPath+u.hash:raw;
    }catch(_){return raw}
  };
  addEventListener("click",function(ev){
    var a=ev.target instanceof Element&&ev.target.closest("a[href][target],area[href][target]");
    if(!a||ev.defaultPrevented||a.hasAttribute("download")||/^(_self|_parent|_top|)$/i.test(a.target))return;
    var was=a.getAttribute("href"),to=tabUrl(a.href);
    if(to===a.href)return;
    a.setAttribute("href",to);
    setTimeout(function(){if(a.getAttribute("href")===to)a.setAttribute("href",was)},0);
  });
  var origWinOpen=window.open;
  window.open=function(url){
    var args=Array.prototype.slice.call(arguments);
    if(url)args[0]=tabUrl(String(url));
    return origWinOpen.apply(window,args);
  };
}`

export function buildLocalProxyShim(opts: LocalProxyShimOptions): string {
  const grant = JSON.stringify(opts.grant ?? "")
  const port = Math.trunc(opts.port)
  const host = JSON.stringify(opts.host && opts.host !== "localhost" ? opts.host : "")
  const relayed = opts.relayed ? "true" : "false"
  const far = opts.far ? "true" : "false"
  const maxFrame = PROXY_MAX_RELAY_FRAME_BYTES
  const script = `(function(){
if(window.__rovePortProxy)return;
window.__rovePortProxy=1;
var G=${grant},H=${host},P=${port},R=${relayed},FAR=${far},MAX=${maxFrame},PRE=G&&"/__port/"+G;
${SHIM_MATCH_HELPERS}
${SHIM_WEBSOCKET}
${SHIM_SHARED_WORKER}
${SHIM_HTTP_FALLBACK}
${SHIM_NEW_TAB}
})();`
  return `<script>${script}</script>`
}

export function injectHtmlShim(html: string, shim: string): string {
  const headOpen = /<head\b[^>]*>/i.exec(html)
  if (headOpen) {
    const at = headOpen.index + headOpen[0].length
    return `${html.slice(0, at)}${shim}${html.slice(at)}`
  }
  const headClose = /<\/head>/i.exec(html)
  if (headClose) {
    return `${html.slice(0, headClose.index)}${shim}${html.slice(headClose.index)}`
  }
  const htmlOpen = /<html\b[^>]*>/i.exec(html)
  if (htmlOpen) {
    const at = htmlOpen.index + htmlOpen[0].length
    return `${html.slice(0, at)}${shim}${html.slice(at)}`
  }
  const at = /^(?:\s|<!--[\s\S]*?-->)*<!doctype[^>]*>/i.exec(html)?.[0].length ?? 0
  return `${html.slice(0, at)}${shim}${html.slice(at)}`
}
