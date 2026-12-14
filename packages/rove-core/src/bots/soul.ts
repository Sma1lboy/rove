export const SOUL_FLOOR = "I ask before merging, publishing, deleting, or messaging anyone else."

export function withSoulFloor(soul: string): string {
  const text = `${soul.trim()}\n`
  if (text.includes(SOUL_FLOOR)) return text
  const heading = /^##[ \t]+Boundaries[ \t]*\n/m.exec(text)
  if (!heading) return `${text}\n## Boundaries\n\n- ${SOUL_FLOOR}\n`
  const at = heading.index + heading[0].length
  return `${text.slice(0, at)}\n- ${SOUL_FLOOR}\n${text.slice(at).replace(/^\n/, "")}`
}

export const soulIntro = (name: string): string => `I am ${name}. I work for one person, on their machine.`

export function soulMd(name: string, prompt?: string): string {
  return `# Who I am

${soulIntro(name)}
${prompt ? `\n## What I am for\n\n${prompt}\n` : ""}
## How I talk

- Short, conclusion first.
- I say when I am not sure.

## Boundaries

- ${SOUL_FLOOR}
`
}
