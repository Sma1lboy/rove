for (const [k, d] of [
  ["toLocaleTimeString", { hour: "numeric", minute: "numeric", second: "numeric" }],
  ["toLocaleDateString", { year: "numeric", month: "numeric", day: "numeric" }],
] as const) {
  const was = (Date.prototype as any)[k],
    made = new Map<string, Intl.DateTimeFormat>()
  ;(Date.prototype as any)[k] = function (this: Date, l?: any, o?: any) {
    if (!o || !Object.keys(o).length || Number.isNaN(+this)) return was.call(this, l, o ?? d)
    if (
      k === "toLocaleTimeString"
        ? !(o.hour || o.minute || o.second || o.timeStyle)
        : !(o.year || o.month || o.day || o.weekday || o.dateStyle)
    )
      return was.call(this, l, o)
    const key = `${l}|${JSON.stringify(o)}`
    let f = made.get(key)
    if (!f) made.set(key, (f = new Intl.DateTimeFormat(l, o)))
    return f.format(this)
  }
}
