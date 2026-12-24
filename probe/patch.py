import sys
p=sys.argv[1]+"/packages/rove-harness/e2e/iphone/phone.ts"
s=open(p).read()
def sub(a,b):
    global s
    assert s.count(a)==1,a
    s=s.replace(a,b)
sub('import { spawnSync } from "node:child_process"','import { spawn, spawnSync } from "node:child_process"')
sub('export class Stopped extends Error {}','''export class Stopped extends Error {}
const wire: string[] = []
const noted = (way: string, data: unknown) => {
  const text = typeof data === "string" ? data : `<${(data as { byteLength?: number }).byteLength} bytes>`
  wire.push(`${new Date().toISOString().slice(11, 23)} ${way} ${text.length} ${text.slice(0, 160)}`)
  if (wire.length > 40) wire.shift()
}
let looks = 0''')
sub('far.onmessage = (e) => void ws.send(','far.onmessage = (e) => void (noted("to page", e.data), 0) || void ws.send(')
sub('''        const { far, wait } = ws.data
        if (far.readyState''','''        const { far, wait } = ws.data
        noted("from page", m)
        if (far.readyState''')
sub('''    const late = Bun.sleep(ms).then(() => null)
''','''    const late = Bun.sleep(ms).then(() => null)
    const from = Date.now()
    let looked = false
    let over = false
    void said.then(() => {
      over = true
      if (Date.now() - from > 8000) console.log(`  ! job ${id} answered after ${Date.now() - from} ms`)
    })
''')
sub('''      if (got === undefined) continue
''','''      if (got === undefined) {
        if (!looked && !over && Date.now() - from > 8000 && looks < 4) {
          looked = true
          looks++
          console.log(`  ! job ${id} unanswered for 8 s: ${job.src.replace(/\\\\s+/g, " ").slice(0, 160)}\\\\n${wire.slice(-12).join("\\\\n")}`)
          spawn(process.env.LOOK as string, [`${process.env.PHONE_OUT}/look-${looks}.txt`], { stdio: "ignore" })
        }
        continue
      }
'''.replace('\\\\','\\'))
sub('''      answers.delete(id)
      if (got === null) throw''','''      if (got === null) {
        const back = await Promise.race([said.then(() => true), Bun.sleep(150_000).then(() => false)])
        console.log(`  ! after ${ms} ms without an answer the page ${back ? "came back" : "did not come back"} at ${Date.now() - from} ms`)
      }
      answers.delete(id)
      if (got === null) throw''')
open(p,"w").write(s)
