export class Report {
  failed = 0
  private readonly from = performance.now()
  add(what: string, fine: boolean, detail = "") {
    if (!fine) this.failed++
    const at = ((performance.now() - this.from) / 1000).toFixed(1).padStart(5)
    console.log(`${at}s ${fine ? "ok  " : "FAIL"} ${what}${detail ? `: ${detail}` : ""}`)
  }
  async guard(what: string, run: () => Promise<unknown>) {
    try {
      await run()
    } catch (error) {
      this.add(what, false, String(error).slice(0, 600))
    }
  }
}
