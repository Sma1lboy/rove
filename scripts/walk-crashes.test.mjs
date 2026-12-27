import assert from "node:assert/strict"
import test from "node:test"
import {
  afterRerun,
  countText,
  crashText,
  isKnownCrash,
  mapRows,
  onlyKnownCrash,
  withoutStack,
} from "./walk-crashes.mjs"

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
  const storage = { text: "WPENetworkProcess 8783\nSignal: 6 (ABRT)\n" }
  assert.equal(countText({ stacks: [storage], bare: 0, off: false }), "1, the storage process crashed")
  assert.equal(countText({ stacks: [], bare: 0, off: true }), "0, dumps were turned off: do not trust this count")
})

const WPE = "libWPEWebKit-2.0.so.1"
const compositor = (pid) => ({
  pid,
  text: `WPEWebProcess ${pid}\nSignal: 11 (SEGV)\n#0 ${WPE}+0x5eb7bda\n#1 ${WPE}+0x2ec0c90\n#2 ${WPE}+0x2ec2c8f\n#3 ${WPE}+0x2ec3afc\n`,
})
const other = (pid) => ({ pid, text: `WPEWebProcess ${pid}\nSignal: 11 (SEGV)\n#0 libc.so.6+0xb93d7\n` })
const named = (pid) =>
  `✗ open: THE BROWSER CRASHED (page process ${pid}, still writing its dump); Timeout 15000ms exceeded.`
const anonymous = "✗ open: THE BROWSER CRASHED; the step said: Error: screenshot: Target crashed"

test("only the three functions in a row, in WebKit's library, are the known crash", () => {
  assert.equal(isKnownCrash(compositor("7").text), true)
  assert.equal(isKnownCrash(other("7").text), false)
  assert.equal(isKnownCrash("#0 libWPEWebKit-2.0.so.1.10.2+0x5eb7bda"), true)
  assert.equal(isKnownCrash("#0 libWPEWebKit-2.0.so.1.10.2+0x5eb7bdb"), false)
  assert.equal(isKnownCrash(`#0 ${WPE}+0x2ec0c90\n#1 ${WPE}+0x2ec3afc\n#2 ${WPE}+0x2ec2c8f`), false)
  assert.equal(isKnownCrash("#0 a.so+0x2ec0c90\n#1 a.so+0x2ec2c8f\n#2 a.so+0x2ec3afc"), false)
})

test("a walk runs again only when the known crash explains every failed step", () => {
  const ask = (log, stacks, more) =>
    onlyKnownCrash({ log, stacks, bare: 0, off: false, browsers: ["webkit-2311"], ...more })
  assert.equal(ask(named("7"), [compositor("7"), other("8")]), true)
  assert.equal(ask("✗ list: evaluate: Target page, context or browser has been closed", [compositor("7")]), true)
  assert.equal(ask(named("8"), [compositor("7"), other("8")]), false)
  assert.equal(ask(anonymous, [compositor("7"), other("8")]), false)
  assert.equal(ask(`${named("7")}\n✗ the quote names the file in full: "plan.md"`, [compositor("7")]), false)
  assert.equal(ask(named("7"), [other("7")]), false)
  assert.equal(ask("an error without a failed step", [compositor("7")]), false)
  assert.equal(ask(named("7"), [compositor("7")], { bare: 1 }), false)
  assert.equal(ask(named("7"), [compositor("7")], { off: true }), false)
  assert.equal(ask(named("7"), [compositor("7")], { browsers: ["webkit-2312"] }), false)
})

test("a named crash in the graphics driver during a step runs the walk again; one while a page closes does not", () => {
  const driver = (tail) => ({
    pid: "7",
    text: `WPEWebProcess 7\n#0 libgallium-26.2.4.so+0x929252\n#1 ${WPE}+0x5f84135${tail}`,
  })
  const ask = (log, stacks) => onlyKnownCrash({ log, stacks, bare: 0, off: false, browsers: ["webkit-2311"] })
  assert.equal(ask(named("7"), [driver("")]), true)
  assert.equal(ask(named("7"), [driver("\n#2 libc.so.6+0x4a9de exit")]), false)
  assert.equal(ask("✗ list: tap: Timeout 6000ms exceeded.", [driver("")]), false)
  const first = { state: "red", said: "failed (1)", stacks: [driver("")] }
  assert.deepEqual(afterRerun(first, { state: "ok", said: "ok", stacks: [driver("")] }), {
    red: false,
    text: "a crash in the graphics driver; run once more: ok",
  })
})

test("a crash that names no process is the last one before it was seen", () => {
  const at = (time, one) => ({ ...one, text: `${one.text}Timestamp: Sat 2026-12-26 ${time} UTC (6min ago)\n` })
  const log = "✗ open: THE BROWSER CRASHED (seen at 2026-12-26T19:01:50.120Z); the step said: Target crashed"
  const ask = (...stacks) => onlyKnownCrash({ log, stacks, bare: 0, off: false, browsers: ["webkit-2311"] })
  const early = at("18:56:40", other("6"))
  const late = at("19:02:34", other("9"))
  assert.equal(ask(early, late, at("19:01:37", compositor("7"))), true)
  assert.equal(ask(at("18:50:00", compositor("7")), at("19:01:37", other("8"))), false)
  assert.equal(ask(at("19:02:00", compositor("7")), late), false)
})

test("the second run decides, and the same crash in it is red", () => {
  const first = { state: "red", said: "failed (1)", stacks: [compositor("7")] }
  const after = (state, said, stacks) => afterRerun(first, { state, said, stacks })
  assert.deepEqual(after("ok", "ok", [other("9")]), {
    red: false,
    text: "WebKit's own compositor crash, 1 time; run once more: ok",
  })
  assert.equal(after("red", "failed (1)", []).red, true)
  assert.deepEqual(after("ok", "ok", [compositor("9")]), {
    red: true,
    text: "WebKit's own compositor crash, 2 times; run once more: red, ok, crashed the same way",
  })
})
