import assert from "node:assert/strict"
import test from "node:test"
import { countText, crashText, mapRows, withoutStack } from "./walk-crashes.mjs"

const rows = mapRows(`7fba50f2b000-7fba50f40000 r--p 00000000 08:01 11 /home/someone/lib/libgallium.so
7fba50f40000-7fba52b1e000 r-xp 00015000 08:01 11 /home/someone/lib/libgallium.so
7fba60000000-7fba60001000 rw-p 00000000 00:00 0
`)

test("a frame in a library that is gone is named from where the library was, without its folder", () => {
  const info = `           PID: 7 (WPEWebProcess)
        Signal: 11 (SEGV)
  Command Line: /home/someone/bin/WPEWebProcess 12
    Executable: /home/someone/bin/WPEWebProcess
       Message: Process 7 (WPEWebProcess) of user 1001 dumped core.

                Stack trace of thread 7:
                #0  0x00007fba51815584 n/a (n/a + 0x0)
                #1  0x00007fbabca95387 n/a (libEGL_mesa.so.0 + 0x23387)
                #2  0x00007fba60000010 n/a (n/a + 0x0)
                #3  0x0000000000000012 n/a (n/a + 0x0)
                #4  0x00007fbabd000000 __poll (libc.so.6 + 0x99)

                Stack trace of thread 8:
                #0  0x00007fbabd000001 kill (libc.so.6 + 0x100)`
  assert.equal(
    crashText(info, rows),
    `Signal: 11 (SEGV)
#0 libgallium.so+0x8ea584
#1 libEGL_mesa.so.0+0x23387
#2 no-file+0x10 (not code)
#3 in no library seen
#4 libc.so.6+0x99 __poll`,
  )
})

test("a crash whose stack was not kept says so", () => {
  assert.equal(crashText("Signal: 6 (ABRT)", rows), "Signal: 6 (ABRT)\nno stack")
})

test("a crash without a stack is counted once, and a count made with dumps off says so", () => {
  const kernel = [
    "kernel: eadedCompositor[26760]: segfault at 7faa25729252 ip 00007faa25729252",
    "kernel: traps: WebCore: Worker[25336] trap invalid opcode ip:7faa8f947119",
    "kernel: Out of memory: Killed process 9 (bun)",
  ]
  const known = { text: "", thread: "26760" }
  assert.equal(withoutStack(kernel, [known]), 1)
  assert.equal(withoutStack(kernel, [known, { text: "" }]), 0)
  assert.equal(countText({ stacks: [known], bare: 1, off: false }), "2 (1 without a stack)")
  assert.equal(countText({ stacks: [], bare: 0, off: true }), "0, dumps were turned off: do not trust this count")
})
