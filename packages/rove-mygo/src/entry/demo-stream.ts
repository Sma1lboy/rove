const G = globalThis as any
const REPLY =
  'I traced the refund path end to end. The handler reads the clock **twice**, so a slow machine can cross the five-minute limit between the two reads.\n\n```ts\nconst now = clock.now()\nif (now - event.sentAt > TOLERANCE_MS) return reject("stale")\nawait refunds.apply(event)\n```\n\n| run | result | drift |\n|---|---|---|\n| 7 | failed | 1 ms |\n| 16 | failed | 2 ms |\n\n- pass `now` down instead of reading it again\n- keep the comparison strict, 和注释里写的一致\n\n'
G.__stream = (ms: number) => {
  const demo = G.__roveDemo,
    taskId = new URLSearchParams(location.search).get("task") ?? "B-MOMO",
    t0 = performance.now()
  let n = 0
  const all = REPLY.repeat(Math.ceil(((ms / 50) * 12) / REPLY.length))
  const tick = () => {
    n += 12
    const done = performance.now() - t0 > ms
    demo.push("live.update", {
      taskId,
      tabId: "tab-1",
      live: done ? null : { working: true, text: all.slice(0, n), settled: "", ask: null, mode: "default" },
    })
    if (!done) setTimeout(tick, 50)
    else demo.say("assistant", all.slice(0, n))
  }
  tick()
}

export {}
