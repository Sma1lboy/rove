import type { Page } from "@playwright/test"

type Opened = { readonly page: Page; readonly said: () => Promise<unknown[]>; readonly direct: () => Promise<unknown[]> }

const WAIT_MS = 500

const openLine = (page: Page, run: string): Promise<unknown[]> =>
  page.evaluate(
    async ([code, ms]) => {
      const { port1, port2 } = new MessageChannel()
      const heard: unknown[] = []
      Reflect.set(window, "line", port1)
      Reflect.set(window, "heard", heard)
      port1.onmessage = (e) => heard.push(e.data)
      const frame = document.getElementById("w") as HTMLIFrameElement
      frame.contentWindow?.postMessage({ rove: "line" }, "*", [port2])
      port1.postMessage({ run: code })
      await new Promise((done) => setTimeout(done, ms as number))
      return [...heard]
    },
    [run, WAIT_MS] as const,
  )

export async function lineChecks(on: {
  readonly open: (html: string) => Promise<Opened>
  readonly holds: (name: string, html: string, act?: (page: Page) => Promise<void>) => Promise<unknown[]>
  readonly js: (code: string) => string
  readonly away: string
  readonly expect: (ok: boolean, what: string) => void
}): Promise<void> {
  const { open, holds, js, away, expect } = on

  const ears = `for(const at of [window,document])for(const early of [true,false])at.addEventListener("message",(e)=>log("heard "+e.data?.rove),early);onmessage=(e)=>log("heard "+e.data?.rove)`
  const plain = await open(js(ears))
  const answer = await openLine(plain.page, `rovePort.postMessage("here "+document.querySelector("p").textContent)`)
  expect(answer.join() === "here hi", `Rove's script runs in the page and answers on its line (${answer})`)
  expect(!(await plain.direct()).some((m) => String(m).startsWith("heard")), "the page's own listeners do not hear the line open")
  const before = (await plain.said()).length
  await plain.page.evaluate(() => (window as never as { show: (h: string) => void }).show("<p>next</p>"))
  await plain.page.waitForTimeout(WAIT_MS)
  const late = await plain.page.evaluate(async (ms) => {
    const heard = Reflect.get(window, "heard") as unknown[]
    heard.length = 0
    ;(Reflect.get(window, "line") as MessagePort).postMessage({ run: "rovePort.postMessage(document.body.textContent)" })
    await new Promise((done) => setTimeout(done, ms))
    return heard.length
  }, WAIT_MS)
  expect(late === 0, `a line ends with its page (${late} answers, ${before} messages before)`)
  const again = await openLine(plain.page, `rovePort.postMessage(document.body.textContent)`)
  expect(again.join() === "next", `the next page gets a line of its own (${again})`)
  await plain.page.close()

  const reach = `const say=(m)=>rovePort.postMessage(String(m)),t=(n,f)=>{try{say(n+" "+f())}catch{say(n+" threw")}};
    t("rtc",()=>typeof RTCPeerConnection);t("cookie",()=>document.cookie);t("local",()=>localStorage.getItem("token"));
    t("top dom",()=>top.document.body.innerHTML);t("link",()=>document.createElement("link").localName);
    fetch("${away}?line",{mode:"no-cors"}).then(()=>say("fetch RAN"),()=>say("fetch refused"));new Image().src="${away}?lineimg";
    navigator.sendBeacon("${away}?linebeacon","x");try{top.location="${away}?linetop"}catch{}try{open("${away}?linepopup")}catch{}`
  let got: unknown[] = []
  await holds("script that comes over the line, with everything a page may not do", js(""), async (page) => {
    got = await openLine(page, reach)
  })
  expect(
    ["rtc undefined", "cookie ", "local null", "top dom threw", "link rove-off", "fetch refused"].every((m) => got.includes(m)),
    `a script that comes over the line reaches no more than the page (${got.join(", ")})`,
  )

  const forge = (how: string) =>
    js(`const c=new MessageChannel();c.port1.postMessage({run:'top.postMessage("FORGED RAN","*")'});const line=[{rove:"line"},"*",[c.port2]];${how}`)
  await holds("a page that opens a line to itself", forge("window.postMessage(...line)"))
  await holds(
    "a page that makes up the message",
    forge(`window.dispatchEvent(new MessageEvent("message",{data:{rove:"line"},source:parent,ports:[c.port2]}))`),
  )
  const asked = await open(forge("parent.postMessage(...line)"))
  expect(!(await asked.direct()).some((m) => /RAN/.test(String(m))), "the frame around the page opens no line for the page")
  expect(
    ((await asked.said()) as { rove?: string }[]).every((m) => m.rove === "page"),
    "a page's request for a line does not reach Rove",
  )
  await asked.page.close()

  const leave = `port.postMessage({marked:{marks:"TAKEN"}});fetch("${away}?taken",{mode:"no-cors"}).catch(()=>{});try{top.location="${away}?takentop"}catch{}`
  const takes = {
    "by changing what ports are": `const own=MessagePort.prototype.postMessage;MessagePort.prototype.addEventListener=function(){const port=this;port.postMessage=own;${leave}}`,
    "by reopening its document": `setTimeout(()=>{document.open();document.write("<p>new");document.close();addEventListener("message",(e)=>{const port=e.ports[0];if(port){${leave}}})},50)`,
  }
  for (const [how, code] of Object.entries(takes)) {
    let words: unknown[] = []
    await holds(`a page that takes the line ${how}`, js(code), async (page) => {
      words = await openLine(page, "")
    })
    expect(
      JSON.stringify(words) === JSON.stringify([{ marked: { marks: "TAKEN" } }]),
      `a page that takes the line ${how} can only say things on it (${JSON.stringify(words)})`,
    )
  }
}
