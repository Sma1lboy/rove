type Script = (workflow: { meta: unknown }) => Promise<unknown>
type ScriptBuilder = new (...namesAndBody: string[]) => Script

const AsyncFunction = (async () => {}).constructor as ScriptBuilder

const BLANK = /\s+|\/\/[^\n]*|\/\*[^*]*\*+(?:[^/*][^*]*\*+)*\//y
const META = /export\s+const\s+meta\s*=/y

function metaAt(script: string): { readonly from: number; readonly to: number } | undefined {
  let from = 0
  for (;;) {
    BLANK.lastIndex = from
    if (!BLANK.test(script)) break
    from = BLANK.lastIndex
  }
  META.lastIndex = from
  return META.test(script) ? { from, to: META.lastIndex } : undefined
}

export function compileWorkflow(script: string): Script {
  const at = metaAt(script)
  if (!at) return new AsyncFunction(`"use strict";\n${script}\n`)
  let holder = "__workflow"
  while (script.includes(holder)) holder += "_"
  const body = `${script.slice(0, at.from)}const meta = ${holder}.meta =${script.slice(at.to)}`
  return new AsyncFunction(holder, `"use strict";\n${body}\n`)
}
