// helpers on top of cdp.mjs: clickRe(/re/) matches the visible control's text with whitespace folded
const K = process.env.K
export const c = await import(K + "/cdp.mjs")
export const T = async (n, from) => { let s = (await c.text()).replace(/\s+/g, " "); if (from) s = s.replace(from, ""); return s.slice(0, n) }
export const clickRe = async (re, sel = "button,a,[role=button],[role=option],[role=tab],[role=menuitem],[role=switch]") => {
  const p = await c.ev(String.raw`(() => { const re = ${re}; const all = [...document.querySelectorAll(${JSON.stringify(sel)})].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 }); const tx = e => ((e.getAttribute("aria-label") || "") + " " + (e.innerText || "")).replace(/\s+/g, " ").trim(); const e = all.find(e => re.test(tx(e))); if (!e) return null; e.scrollIntoView({block:"nearest"}); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, t: tx(e).slice(0, 60) } })()`)
  if (!p) { console.log("no match " + re); return false }
  await c.clickAt(p.x, p.y); console.log(`clicked [${p.t}] @${Math.round(p.x)},${Math.round(p.y)} ${(Date.now() / 1000).toFixed(1)}`); return p
}
