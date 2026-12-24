const CODE_OR_MATH =
  /(^|\n)[ \t]*(`{3,}|~{3,})[^\n]*(?:\n[\s\S]*?(?:\n[ \t]*\2[^\n]*|(?![\s\S]))|(?![\s\S]))|(`+)(?!`)(?:(?!\n\s*\n)[\s\S])*?[^`]\3(?!`)|^([ \t]*)\$\$([^$]+)\$\$[ \t]*$|\$\$[^$]+\$\$|^([ \t]*)(\\begin\{([a-z]+\*?)\}[\s\S]*?\\end\{\8\})[ \t]*$/gim

export const hasMath = (source: string): boolean => /\$|\\begin\{/.test(source)

const NUMBERED = /\\(begin|end)\{(equation|align|gather|alignat)\}/g
const plainNumbers = (body: string): string => body.replace(NUMBERED, "\\$1{$2*}").replace(/\\label\{[^{}]*\}/g, "")

export function mathSource(source: string): string {
  return source.replace(CODE_OR_MATH, (all, ...found: (string | undefined)[]) => {
    const indent = found[3] ?? found[5]
    const body = found[4] ?? found[6]
    return indent === undefined || body === undefined
      ? all
      : `${indent}$$\n${indent}${plainNumbers(body.trim())}\n${indent}$$`
  })
}
