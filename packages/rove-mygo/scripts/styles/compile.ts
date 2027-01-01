import { readFileSync } from "node:fs"
import { dirname, extname } from "node:path"
import { compile } from "@tailwindcss/node"
import { Scanner } from "@tailwindcss/oxide"
import { Features, transform } from "lightningcss"

const UA = `@layer ua {
  html,body,div,p,section,article,main,aside,header,footer,nav,form,ul,ol,dl,dt,dd,figure,figcaption,blockquote,pre,h1,h2,h3,h4,h5,h6,hr,details,summary,fieldset,output.b,address,option { display: block }
  li { display: block } table { display: table } thead,tbody,tfoot { display: table-row-group } tr { display: table-row } td,th { display: table-cell; padding: 1px }
  button,textarea,input,select,progress,meter,video,iframe,canvas { display: inline-block }
  head,script,style,template,title,link,meta,source,datalist,[hidden],[popover]:not([data-popover-open]),dialog:not([open]),details:not([open])>:not(summary) { display: none }
  b,strong,th,h1,h2,h3,h4,h5,h6 { font-weight: 700 } i,em,cite { font-style: italic } code,pre,kbd,samp { font-family: monospace }
  p,ul,ol,dl,pre,blockquote { margin-top: 1em; margin-bottom: 1em } ul,ol { padding-left: 40px } pre { white-space: pre } button { text-align: center } textarea { white-space: pre-wrap }
  u,ins { text-decoration-line: underline } s,del { text-decoration-line: line-through } h1 { font-size: 2em } h2 { font-size: 1.5em } h3 { font-size: 1.17em } hr { border-top: 1px solid }
  a[href] { text-decoration-line: underline; cursor: pointer }
  dialog { display: block; position: absolute; padding: 1em; margin: auto; border: 1.5px solid; width: fit-content; height: fit-content }
}\n`

export const withoutBrowserDefaults = (css: string) => css.replace(/^@layer ua\{[\s\S]*?\}\}/, "")

export async function compileStyles(tailwind: string, files: string[], added: string[]): Promise<string> {
  const compiler = await compile(readFileSync(tailwind, "utf8"), { base: dirname(tailwind), onDependency() {} })
  const sources = files.map((file) => ({ content: readFileSync(file, "utf8"), extension: extname(file).slice(1) }))
  const own = added.map((file) => readFileSync(file, "utf8")).join("\n")
  const css = `${UA}${compiler.build(new Scanner({}).scanFiles(sources))}\n${own}`
  return transform({
    filename: "rove-web.css",
    code: Buffer.from(css),
    include: Features.Nesting,
    minify: true,
    errorRecovery: true,
  }).code.toString()
}
