const range = (n: number) => Array.from({ length: n }, (_, i) => i)
const WORDS = "Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau. "
const TILE = `<path d="M0 0h20v20H0z"/>`
const CLIP = "data:video/webm;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZwEAAAAAAAJKEU2bdLlNu4tTq4QVSalmU6yBbk27i1OrhBZUrmtTrIGTTbuLU6uEH0O2dVOsgdRNu4xTq4QcU7trU6yCAjjsrgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBEiYRDNIKPTYCGQ2hyb21lV0GGQ2hyb21lFlSua7yuuteBAXPFh/lMmkeUEAWDgQFV7oEBhoVWX1ZQOOCdsIEguoEUU8CBAVWwkFWxgQFVuYECVbqBDVW7gQEfQ7Z1AQAAAAAAAVjngQCg5KG5gQAAAJACAJ0BKiAAFAACRwiFhYiZhIgMggJ1qgIH+SJMIP740Av9x2BuvFv/5aF/5aF/5aF/ytAAdaGmpqTugQGlnzACAJ0BKiAAFAAHBwiFhYiZhIgmAgAHkPPJwP7wXQCgzqGugQA8APEBAAkQgAAYDNDPkNuUcEN7AP70vu/43m81rW//8Cd/8Cd/8Cd/4Dv4wHWhmKaW7oEBpZGxAQAcETwAGAAYWC/0AAhwAPuBAKDNoa2BAHgA0QEACRBYABgAHlf0DABBDgD++U8//4DdfFtMv/84i/+cRf/OIv/NwAB1oZimlu6BAaWRsQEAHBEsABgAGFgv9AAIcAD7gTygzqGugQC0ABECAAkQSAAYB0gIIJnzDQBGwQD++b4X/+LORiOzzf/6u2+rtvq7b/qygHWhmKaW7oEBpZGxAQAcERwAGAAYWC/0AAhwAPuBeBxTu2uNu4uzgQC3hveBAfGB1A=="
const COVER = `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='320' height='200'><rect width='320' height='200' fill='seagreen'/></svg>`

export const SLIPS: Readonly<Record<string, { readonly style: string; readonly body: string; readonly scroll?: number }>> = {
  names: {
    style: "svg{width:90px;height:90px;fill:var(--brand)}math{font-size:20px}",
    body: `<svg width="0" height="0" style="position:absolute"><symbol id="mark" viewBox="0 0 20 20" sketch:type="page" inkscape:label="a"><g @click="go()" {...rest} xlink:title="b">${TILE}</g></symbol></svg><button><svg @click="open = !open" :class="{ on: open }" v-on:click="go" x-transition:enter="slow" [attr.fill]="shade" (click)="go()" *ngif="open" "quoted" 1st="a" é:è="a" viewBox="0 0 20 20">${TILE}<x:mark></x:mark></svg> Menu</button><svg><use href="#mark"/></svg><math :title="sum" @click="go()"><mi>a</mi><mo>+</mo><mi>b</mi></math>`,
  },
  log: {
    style: "pre{margin:0;overflow-x:clip}",
    body: `<pre>${range(48_000).map((i) => `10:00:00 INFO worker-${i} finished a job in ${i % 900} ms`).join("\n")}</pre>`,
    scroll: 9000,
  },
  columns: {
    style: "div{column-count:3;height:480px;font:bold 20px sans-serif}p{background:color-mix(in srgb,var(--bad) 25%,var(--card));border:3px solid var(--bad);border-radius:12px;margin:0 0 8px;padding:4px}@media(max-width:700px){div{column-count:2;font-size:15px}}",
    body: `<div><p>${WORDS.repeat(9)}</p><p>${WORDS.repeat(5)}</p></div>`,
  },
  pulled: {
    style: "header{height:1000px;background:var(--line)}section{height:400px;padding-top:1px;background:var(--good)}article{margin:-260px auto 0;width:300px;height:220px;background:var(--brand)}",
    body: "<header></header><section><article>Sign up</article></section>",
  },
  rowspan: {
    style: "table{border-collapse:collapse;width:100%}td{padding:24px;border:1px solid var(--line);font-weight:bold}tr:nth-child(even){background:var(--brand)}",
    body: `<table>${range(5).map((i) => `<tr><td rowspan="2">Day ${i}<td>9:00<tr><td>10:00`).join("")}</table>`,
  },
  poster: {
    style: "video{display:block;width:320px;height:200px}",
    body: `<video muted preload="auto" poster="${COVER}" src="${CLIP}"></video>`,
  },
  submit: {
    style: "input{display:block;background:var(--brand);color:var(--card);border:0;margin:0 0 6px;font:900 64px sans-serif}@media(max-width:700px){input{font-size:48px}}",
    body: `<form>${range(4).map(() => "<input type=submit><input type=reset>").join("")}<input type=image alt="Go" src="/photo.png" width="300" height="60"></form>`,
  },
  numbers: {
    style: `ol{list-style:none;padding:0;margin:0;font:900 64px/1.1 sans-serif}li::before{content:counter(list-item) " "}.skips{list-style:decimal inside}.skips li::before{content:none}.skips li:first-child{display:none}`,
    body: `<ol start="888">${range(6).map(() => "<li>A").join("")}</ol><ol class="skips">${range(5).map(() => "<li>B").join("")}</ol>`,
  },
}
